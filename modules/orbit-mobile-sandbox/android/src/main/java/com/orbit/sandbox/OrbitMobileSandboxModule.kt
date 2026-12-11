package com.orbit.sandbox

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.system.StructStat
import com.orbit.sandbox.network.AuthorizedNetwork
import com.orbit.sandbox.network.MediatedNetworkFetch
import com.orbit.sandbox.network.NetworkAuthorizer
import com.orbit.sandbox.network.NetworkDenied
import com.orbit.sandbox.network.NetworkPolicy
import com.orbit.sandbox.network.NetworkRequest
import com.orbit.sandbox.network.NetworkResponse
import com.orbit.sandbox.network.SafeHeaders
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileDescriptor
import java.io.InterruptedIOException
import java.net.UnknownHostException
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.nio.file.Files
import java.security.MessageDigest
import java.util.ArrayDeque
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLException

private const val DEFAULT_CALL_TIMEOUT_MS = 15_000L
private const val DESCRIBE_TIMEOUT_MS = 5_000L
private const val VALIDATE_TIMEOUT_MS = 8_000L
private const val AUTHORIZE_TIMEOUT_MS = 30_000L
private const val FILE_IO_TIMEOUT_MS = 30_000L
private const val SERVICE_IDLE_TIMEOUT_MS = 30_000L
private const val AUTHORIZE_WAIT_MARGIN_MS = 5_000L
private const val NETWORK_REAUTHORIZE_TIMEOUT_MS = 15_000L
private const val DEFAULT_MAX_FILE_BYTES = 256L * 1024L
private const val DEFAULT_MAX_FILE_LIST_DEPTH = 8
private const val DEFAULT_MAX_FILE_SEARCH_RESULTS = 100
private const val DEFAULT_MAX_NETWORK_REDIRECTS = 5
private const val DEFAULT_MAX_NETWORK_RESPONSE_BYTES = 1024L * 1024L
private const val DEFAULT_NETWORK_TIMEOUT_MS = 20_000L
private const val DEFAULT_MAX_NETWORK_URL_BYTES = 2_048
private const val MAX_LISTED_ENTRIES = 1024
private const val MAX_SEARCH_ENTRIES = 1024
private const val MAX_SEARCH_SCANNED_BYTES = 8L * 1024L * 1024L
private const val MAX_SEARCH_MATCH_TEXT = 240
private const val TEMP_FILE_MODE = 0x180 // 0600: owner read/write only.
private val DEFAULT_ALLOWED_NETWORK_CONTENT_TYPES =
  setOf("text/plain", "text/markdown", "application/json")
private val NETWORK_METHODS = setOf("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE")

/**
 * Expo Modules API bridge and Android platform boundary.
 *
 * Rust inside [OrbitSandboxService] makes every policy, manifest, permission,
 * approval, path and network decision. Kotlin performs no policy evaluation and
 * no code execution. It only forwards validation calls and, after an explicit
 * Rust `allow` for a file operation, performs the bounded operation from the
 * app-private files directory with canonical-path, symlink, regular-file and
 * size checks.
 */
class OrbitMobileSandboxModule : Module() {
  private sealed interface PendingCall {
    fun resolve(response: String)
    fun reject(code: String, message: String?, cause: Throwable? = null)

    class Expo(private val promise: Promise) : PendingCall {
      override fun resolve(response: String) {
        promise.resolve(response)
      }

      override fun reject(code: String, message: String?, cause: Throwable?) {
        promise.reject(code, message, cause)
      }
    }

    class Callback(
      private val onResponse: (String) -> Unit,
      private val onError: (String, String) -> Unit,
    ) : PendingCall {
      override fun resolve(response: String) {
        onResponse(response)
      }

      override fun reject(code: String, message: String?, cause: Throwable?) {
        onError(code, message ?: code)
      }
    }
  }

  /** One in-flight request. Only the bridge thread mutates [timeout]. */
  private class Call(val pending: PendingCall) {
    var timeout: Runnable? = null
  }

  // Every piece of bridge state below is owned by this one thread: JSON parsing,
  // timeout scheduling, replies and binding transitions are all serialized here,
  // so nothing blocks the app main thread and no global lock is needed.
  private val bridgeThread = HandlerThread("OrbitSandboxBridge").apply { start() }
  private val bridgeHandler = Handler(bridgeThread.looper) { message ->
    handleReply(message)
    true
  }
  private val pendingCalls = ConcurrentHashMap<String, Call>()
  private val waiters = ConcurrentLinkedQueue<(Messenger) -> Unit>()
  private val sequence = AtomicInteger(0)

  /**
   * Network fetches block on sockets and re-enter the bridge for Rust
   * authorization, so they run here: the bridge thread must stay free to
   * deliver the authorize replies those calls wait for.
   */
  private val networkExecutor = Executors.newCachedThreadPool { runnable ->
    Thread(runnable, "OrbitSandboxNetwork").apply { isDaemon = true }
  }

  @Volatile private var messenger: Messenger? = null
  @Volatile private var connection: ServiceConnection? = null
  private var boundContext: Context? = null

  private val idleUnbind = Runnable {
    if (pendingCalls.isEmpty()) {
      releaseConnection()
    }
  }
  private val replyMessenger = Messenger(bridgeHandler)

  override fun definition() = ModuleDefinition {
    Name("OrbitMobileSandbox")

    AsyncFunction("describe") { promise: Promise ->
      enqueue("describe", PendingCall.Expo(promise)) { JSONObject() }
    }

    AsyncFunction("validateManifest") { manifestJson: String, promise: Promise ->
      enqueue("validateManifest", PendingCall.Expo(promise)) {
        JSONObject().put("manifest", JSONObject(manifestJson))
      }
    }

    AsyncFunction("checkPermission") { requestJson: String, promise: Promise ->
      enqueue("checkPermission", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("validatePath") { requestJson: String, promise: Promise ->
      enqueue("validatePath", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("validateNetwork") { requestJson: String, promise: Promise ->
      enqueue("validateNetwork", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("validateRequest") { requestJson: String, promise: Promise ->
      enqueue("validateRequest", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("authorizeOperation") { requestJson: String, promise: Promise ->
      enqueue("authorizeOperation", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("readFile") { requestJson: String, promise: Promise ->
      if (!bridgeHandler.post { readFileOnBridge(requestJson, promise) }) {
        promise.reject(
          "SANDBOX_SHUT_DOWN",
          "Sandbox was shut down before the call started.",
          null,
        )
      }
    }

    AsyncFunction("writeFile") { requestJson: String, promise: Promise ->
      postFileOperation(promise) { writeFileOnBridge(requestJson, promise) }
    }

    AsyncFunction("listFiles") { requestJson: String, promise: Promise ->
      postFileOperation(promise) { listFilesOnBridge(requestJson, promise) }
    }

    AsyncFunction("statFile") { requestJson: String, promise: Promise ->
      postFileOperation(promise) { statFileOnBridge(requestJson, promise) }
    }

    AsyncFunction("searchFiles") { requestJson: String, promise: Promise ->
      postFileOperation(promise) { searchFilesOnBridge(requestJson, promise) }
    }

    AsyncFunction("networkFetch") { requestJson: String, promise: Promise ->
      try {
        networkExecutor.execute {
          try {
            networkFetchOnWorker(requestJson, promise)
          } catch (error: Throwable) {
            // Last-resort settlement: the worker never runs on the JS thread,
            // so an escaped exception would otherwise leave the promise open.
            promise.reject(
              "SANDBOX_NETWORK_FAILED",
              error.message ?: "The mediated network fetch failed.",
              error,
            )
          }
        }
      } catch (_: RejectedExecutionException) {
        promise.reject(
          "SANDBOX_SHUT_DOWN",
          "Sandbox was shut down before the call started.",
          null,
        )
      }
    }

    AsyncFunction("shutdown") { promise: Promise ->
      shutdownInternal {
        promise.resolve(JSONObject().put("shutdown", true).toString())
      }
    }

    OnDestroy {
      shutdownInternal()
      networkExecutor.shutdownNow()
      bridgeThread.quitSafely()
    }
  }

  /**
   * Parses the request and registers the call on the bridge thread. Parsing runs
   * there too, so a malformed payload never touches the app main thread.
   */
  private fun enqueue(
    method: String,
    pending: PendingCall,
    timeoutMs: Long = timeoutFor(method),
    params: () -> JSONObject,
  ) {
    val posted = bridgeHandler.post {
      val parsed = try {
        params()
      } catch (error: Exception) {
        pending.reject("SANDBOX_INVALID_JSON", error.message, error)
        return@post
      }
      startCall(method, parsed, pending, timeoutMs)
    }
    if (!posted) {
      pending.reject("SANDBOX_SHUT_DOWN", "Sandbox was shut down before the call started.")
    }
  }

  private fun startCall(
    method: String,
    params: JSONObject,
    pending: PendingCall,
    timeoutMs: Long,
  ) {
    val id = "rn-${sequence.incrementAndGet()}"
    val envelope = JSONObject()
      .put("id", id)
      .put("method", method)
      .put("params", params)
      .toString()

    val call = Call(pending)
    pendingCalls[id] = call
    val timeout = Runnable {
      fail(id, "SANDBOX_TIMEOUT", "Sandbox service did not respond in time.")
    }
    call.timeout = timeout
    bridgeHandler.postDelayed(timeout, timeoutMs)
    bridgeHandler.removeCallbacks(idleUnbind)

    sendOrQueue(id, envelope)
  }

  /** Short budgets for pure policy queries, longer ones where approval or IO is involved. */
  private fun timeoutFor(method: String): Long = when (method) {
    "describe" -> DESCRIBE_TIMEOUT_MS
    "validateManifest",
    "checkPermission",
    "validatePath",
    "validateNetwork",
    "validateRequest" -> VALIDATE_TIMEOUT_MS
    "authorizeOperation" -> AUTHORIZE_TIMEOUT_MS
    else -> DEFAULT_CALL_TIMEOUT_MS
  }

  private fun sendOrQueue(id: String, envelope: String) {
    val current = messenger
    if (current != null) {
      send(current, id, envelope)
      return
    }

    val context = appContext.reactContext?.applicationContext
    if (context == null) {
      fail(id, "SANDBOX_UNAVAILABLE", "No Android context is available.")
      return
    }

    if (connection == null) {
      val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
          val self = this
          bridgeHandler.post {
            if (connection !== self) return@post

            if (service == null) {
              releaseConnection()
              rejectAll("SANDBOX_BIND_FAILED", "Sandbox service binder was null.")
              return@post
            }

            val boundMessenger = Messenger(service)
            messenger = boundMessenger
            while (true) {
              val waiter = waiters.poll() ?: break
              waiter(boundMessenger)
            }
          }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
          // The binding itself stays alive and Android reconnects it because of
          // BIND_AUTO_CREATE. Keep `connection` so the next call does not create a
          // second, leaked binding; only the dead messenger is dropped. The idle
          // timer releases the binding later if nothing else arrives.
          val self = this
          if (connection === self) {
            messenger = null
          }
          bridgeHandler.post {
            if (connection !== self) return@post
            rejectAll("SANDBOX_DISCONNECTED", "Sandbox service disconnected.")
          }
        }

        override fun onBindingDied(name: ComponentName?) {
          val self = this
          if (connection === self) {
            messenger = null
          }
          bridgeHandler.post {
            if (connection !== self) return@post
            releaseConnection()
            rejectAll("SANDBOX_BIND_FAILED", "Sandbox service binding died.")
          }
        }

        override fun onNullBinding(name: ComponentName?) {
          val self = this
          if (connection === self) {
            messenger = null
          }
          bridgeHandler.post {
            if (connection !== self) return@post
            releaseConnection()
            rejectAll("SANDBOX_BIND_FAILED", "Sandbox service returned no binder.")
          }
        }
      }

      connection = serviceConnection
      boundContext = context
      val bound = context.bindService(
        Intent(context, OrbitSandboxService::class.java),
        serviceConnection,
        Context.BIND_AUTO_CREATE,
      )
      if (!bound) {
        releaseConnection()
        rejectAll("SANDBOX_BIND_FAILED", "Unable to bind sandbox service.")
        return
      }
    }

    waiters.add { service ->
      // The call may already have timed out or been rejected while it was queued.
      if (pendingCalls.containsKey(id)) {
        send(service, id, envelope)
      }
    }
  }

  private fun send(service: Messenger, id: String, envelope: String) {
    val message = Message.obtain(null, SandboxProtocol.MESSAGE_CALL).apply {
      data.putString(SandboxProtocol.KEY_REQUEST, envelope)
      replyTo = replyMessenger
    }
    try {
      service.send(message)
    } catch (error: Exception) {
      fail(id, "SANDBOX_SEND_FAILED", error.message ?: "Unable to send sandbox request")
    }
  }

  private fun handleReply(message: Message) {
    val response = message.data?.getString(SandboxProtocol.KEY_RESPONSE) ?: return
    val id = runCatching { JSONObject(response).optString("id") }.getOrDefault("")
    succeed(id, response)
  }

  private fun succeed(id: String, response: String) {
    val call = pendingCalls.remove(id) ?: return
    call.timeout?.let(bridgeHandler::removeCallbacks)
    call.pending.resolve(response)
    scheduleIdleUnbind()
  }

  private fun fail(id: String, code: String, message: String) {
    val call = pendingCalls.remove(id) ?: return
    call.timeout?.let(bridgeHandler::removeCallbacks)
    call.pending.reject(code, message)
    scheduleIdleUnbind()
  }

  private fun rejectAll(code: String, message: String) {
    for (id in pendingCalls.keys.toList()) {
      fail(id, code, message)
    }
    waiters.clear()
    scheduleIdleUnbind()
  }

  /** Keeps the binding warm across a burst of calls, then releases it. */
  private fun scheduleIdleUnbind() {
    if (pendingCalls.isNotEmpty() || connection == null) return
    bridgeHandler.removeCallbacks(idleUnbind)
    bridgeHandler.postDelayed(idleUnbind, SERVICE_IDLE_TIMEOUT_MS)
  }

  /** Unbinds the service (if bound) and forgets the connection and messenger. */
  private fun releaseConnection() {
    bridgeHandler.removeCallbacks(idleUnbind)
    // Prefer the context captured at bind time: the React context may already be
    // gone during teardown, and skipping unbind there would leak the binding.
    val context = boundContext ?: appContext.reactContext?.applicationContext
    val serviceConnection = connection
    connection = null
    messenger = null
    boundContext = null
    waiters.clear()
    if (context != null && serviceConnection != null) {
      runCatching { context.unbindService(serviceConnection) }
    }
  }

  private fun shutdownInternal(onDone: (() -> Unit)? = null) {
    val task = Runnable {
      releaseConnection()
      rejectAll("SANDBOX_SHUT_DOWN", "Sandbox was shut down before the call completed.")
      onDone?.invoke()
    }
    if (!bridgeHandler.post(task)) {
      onDone?.invoke()
    }
  }

  /** A Rust authorization call that failed or timed out before a decision. */
  private class AuthorizeFailure(val code: String, message: String) : Exception(message)

  /**
   * Runs one `authorizeOperation` call from a worker thread and waits for its
   * reply. The call itself is registered on the bridge thread, which stays free
   * to deliver the reply while this thread blocks.
   */
  private fun authorizeBlocking(
    params: JSONObject,
    timeoutMs: Long = AUTHORIZE_TIMEOUT_MS,
  ): JSONObject {
    val latch = CountDownLatch(1)
    var response: String? = null
    var failure: AuthorizeFailure? = null

    val posted = bridgeHandler.post {
      startCall(
        "authorizeOperation",
        params,
        PendingCall.Callback(
          onResponse = { value ->
            response = value
            latch.countDown()
          },
          onError = { code, message ->
            failure = AuthorizeFailure(code, message)
            latch.countDown()
          },
        ),
        timeoutMs,
      )
    }

    if (!posted) {
      throw AuthorizeFailure("SANDBOX_SHUT_DOWN", "Sandbox was shut down before the call started.")
    }

    if (!latch.await(timeoutMs + AUTHORIZE_WAIT_MARGIN_MS, TimeUnit.MILLISECONDS)) {
      throw AuthorizeFailure("SANDBOX_TIMEOUT", "Sandbox service did not respond in time.")
    }

    failure?.let { throw it }

    val raw = response
      ?: throw AuthorizeFailure("SANDBOX_INVALID_RESPONSE", "Sandbox policy returned no response.")

    return try {
      JSONObject(raw)
    } catch (error: Exception) {
      throw AuthorizeFailure(
        "SANDBOX_INVALID_RESPONSE",
        error.message ?: "Sandbox response is not JSON.",
      )
    }
  }

  private fun readFileOnBridge(rawRequest: String, promise: Promise) {
    val request = try {
      JSONObject(rawRequest)
    } catch (error: Exception) {
      promise.reject("SANDBOX_INVALID_JSON", error.message, error)
      return
    }

    val manifest = request.optJSONObject("manifest")
    if (manifest == null) {
      promise.reject("SANDBOX_INVALID_REQUEST", "readFile requires a manifest object.", null)
      return
    }

    val pluginId = request.optString("pluginId")
    val manifestPluginId = manifest.optString("pluginId")

    if (pluginId.isNotEmpty() && pluginId != manifestPluginId) {
      promise.reject(
        "SANDBOX_PLUGIN_MISMATCH",
        "The request pluginId does not match the manifest.",
        null,
      )
      return
    }

    val path = request.optString("path")

    if (path.isEmpty()) {
      promise.reject("SANDBOX_INVALID_REQUEST", "readFile requires a path.", null)
      return
    }

    val granted = request.optJSONArray("grantedPermissions") ?: JSONArray()
    val params = JSONObject()
      .put("manifest", manifest)
      .put("operation", "file.read")
      .put("grantedPermissions", granted)
      .put("resource", JSONObject().put("path", path))

    // Forward approval evidence unchanged. Rust binds it to `resource` and
    // rejects a grant for any other path; Kotlin never rewrites that binding.
    request.optJSONObject("approval")?.let { params.put("approval", it) }

    startCall(
      "authorizeOperation",
      params,
      PendingCall.Callback(
        onResponse = { response -> completeReadFile(response, request, promise) },
        onError = { code, message -> promise.reject(code, message, null) },
      ),
      FILE_IO_TIMEOUT_MS,
    )
  }

  private fun writeFileOnBridge(rawRequest: String, promise: Promise) {
    beginFileOperation(
      "file.write",
      "files.write",
      rawRequest,
      promise,
      resource = { request -> fileResource(request, "content", "contentHash") },
      perform = { decision, limits, normalizedPath, request, started ->
        performWrite(decision, limits, normalizedPath, request, started)
      },
    )
  }

  private fun listFilesOnBridge(rawRequest: String, promise: Promise) {
    beginFileOperation(
      "file.list",
      "files.read",
      rawRequest,
      promise,
      resource = { request -> fileResource(request, "maxDepth") },
      perform = { decision, limits, normalizedPath, request, started ->
        performList(decision, limits, normalizedPath, request, started)
      },
    )
  }

  private fun statFileOnBridge(rawRequest: String, promise: Promise) {
    beginFileOperation(
      "file.stat",
      "files.read",
      rawRequest,
      promise,
      resource = { JSONObject() },
      perform = { decision, limits, normalizedPath, request, started ->
        performStat(decision, limits, normalizedPath, request, started)
      },
    )
  }

  private fun searchFilesOnBridge(rawRequest: String, promise: Promise) {
    beginFileOperation(
      "file.search",
      "files.read",
      rawRequest,
      promise,
      resource = { request -> fileResource(request, "query", "maxResults") },
      perform = { decision, limits, normalizedPath, request, started ->
        performSearch(decision, limits, normalizedPath, request, started)
      },
    )
  }

  /** Runs a file operation on the bridge thread; the IO never touches the main thread. */
  private fun postFileOperation(promise: Promise, task: Runnable) {
    if (!bridgeHandler.post(task)) {
      promise.reject(
        "SANDBOX_SHUT_DOWN",
        "Sandbox was shut down before the call started.",
        null,
      )
    }
  }

  /**
   * Forwards one mediated file request to the Rust core and, only after an
   * `allow`, hands the decision to [perform]. The approval evidence is passed
   * through unchanged: Rust binds it to the resource and Kotlin never rewrites
   * that binding. A denial is returned to the caller as the core's decision.
   */
  private fun beginFileOperation(
    operation: String,
    permission: String,
    rawRequest: String,
    promise: Promise,
    resource: (JSONObject) -> JSONObject,
    perform: (JSONObject, JSONObject?, String, JSONObject, Long) -> JSONObject,
  ) {
    val request = try {
      JSONObject(rawRequest)
    } catch (error: Exception) {
      promise.reject("SANDBOX_INVALID_JSON", error.message, error)
      return
    }

    val manifest = request.optJSONObject("manifest")
    if (manifest == null) {
      promise.reject("SANDBOX_INVALID_REQUEST", "$operation requires a manifest object.", null)
      return
    }

    val pluginId = request.optString("pluginId")
    val manifestPluginId = manifest.optString("pluginId")

    if (pluginId.isNotEmpty() && pluginId != manifestPluginId) {
      promise.reject(
        "SANDBOX_PLUGIN_MISMATCH",
        "The request pluginId does not match the manifest.",
        null,
      )
      return
    }

    val path = request.optString("path")

    if (path.isEmpty()) {
      promise.reject("SANDBOX_INVALID_REQUEST", "$operation requires a path.", null)
      return
    }

    val params = JSONObject()
      .put("manifest", manifest)
      .put("operation", operation)
      .put("grantedPermissions", request.optJSONArray("grantedPermissions") ?: JSONArray())
      .put("resource", resource(request).put("path", path))

    request.optJSONObject("approval")?.let { params.put("approval", it) }

    startCall(
      "authorizeOperation",
      params,
      PendingCall.Callback(
        onResponse = { response ->
          completeFileOperation(response, operation, permission, request, promise, perform)
        },
        onError = { code, message -> promise.reject(code, message, null) },
      ),
      FILE_IO_TIMEOUT_MS,
    )
  }

  private fun completeFileOperation(
    response: String,
    operation: String,
    permission: String,
    request: JSONObject,
    promise: Promise,
    perform: (JSONObject, JSONObject?, String, JSONObject, Long) -> JSONObject,
  ) {
    val started = System.currentTimeMillis()
    val envelope = runCatching { JSONObject(response) }.getOrElse { error ->
      promise.reject("SANDBOX_INVALID_RESPONSE", error.message, error)
      return
    }

    if (!envelope.optBoolean("ok", false)) {
      val error = envelope.optJSONObject("error")
      promise.reject(
        error?.optString("code") ?: "SANDBOX_POLICY_FAILED",
        error?.optString("message") ?: "Sandbox policy call failed.",
        null,
      )
      return
    }

    val decision = envelope.optJSONObject("result")

    if (decision == null) {
      promise.reject("SANDBOX_INVALID_RESPONSE", "Sandbox policy returned no decision.", null)
      return
    }

    if (decision.optString("decision") != "allow") {
      promise.resolve(response)
      return
    }

    val normalizedPath = decision.optString("normalizedResource")
    if (normalizedPath.isEmpty()) {
      promise.reject(
        "SANDBOX_INVALID_RESPONSE",
        "Sandbox allowed $operation without an authorized resource.",
        null,
      )
      return
    }

    try {
      val result = perform(
        decision,
        decision.optJSONObject("limits"),
        normalizedPath,
        request,
        started,
      )
      promise.resolve(
        JSONObject()
          .put("id", envelope.optString("id"))
          .put("ok", true)
          .put("result", result)
          .toString(),
      )
    } catch (error: ReadDenied) {
      promise.resolve(
        deniedFileResponse(
          envelope,
          decision,
          request,
          operation,
          permission,
          error.code,
          error.message ?: error.code,
          started,
        ),
      )
    } catch (error: Exception) {
      promise.resolve(
        deniedFileResponse(
          envelope,
          decision,
          request,
          operation,
          permission,
          "read_failed",
          error.message ?: "The bounded file operation failed.",
          started,
        ),
      )
    }
  }

  /** Copies only the operation-specific fields Rust validates into the request. */
  private fun fileResource(request: JSONObject, vararg fields: String): JSONObject {
    val resource = JSONObject()
    for (field in fields) {
      if (request.has(field)) {
        resource.put(field, request.get(field))
      }
    }
    return resource
  }

  private fun performWrite(
    decision: JSONObject,
    limits: JSONObject?,
    normalizedPath: String,
    request: JSONObject,
    started: Long,
  ): JSONObject {
    val content = request.opt("content") as? String
      ?: throw ReadDenied("read_failed", "file.write requires UTF-8 string content.")
    val contentHash = request.opt("contentHash") as? String
      ?: throw ReadDenied("read_failed", "file.write requires the approved content hash.")
    val maxBytes = limits?.optLong("maxFileBytes", DEFAULT_MAX_FILE_BYTES)
      ?: DEFAULT_MAX_FILE_BYTES
    val bytes = content.toByteArray(Charsets.UTF_8)

    if (bytes.size.toLong() > maxBytes) {
      throw ReadDenied(
        "file_too_large",
        "The content is ${bytes.size} bytes; the limit is $maxBytes.",
      )
    }

    // The approval is bound to the host-computed digest: never store bytes the
    // user did not approve.
    if (contentHash != sha256Hex(bytes)) {
      throw ReadDenied("read_failed", "The content does not match the approved content hash.")
    }

    val written = writeSandboxFile(sandboxRoot(), normalizedPath, bytes, maxBytes)

    return JSONObject(decision.toString())
      .put("decision", "allow")
      .put("operation", "file.write")
      .put("path", normalizedPath)
      .put("bytesWritten", written)
      .put("reason", "Permission, approval and path policy allowed the write.")
      .put("reasonCode", "allowed")
      .put(
        "audit",
        auditFor(
          decision.optJSONObject("audit"),
          request.optString("pluginId", ""),
          "file.write",
          "allow",
          "allowed",
          "files.write",
          // Match the native audit: a write is identified by path and digest.
          "$normalizedPath#$contentHash",
          written,
          started,
        ),
      )
  }

  private fun performList(
    decision: JSONObject,
    limits: JSONObject?,
    normalizedPath: String,
    request: JSONObject,
    started: Long,
  ): JSONObject {
    val depthLimit = (limits?.optInt("maxFileListDepth", DEFAULT_MAX_FILE_LIST_DEPTH)
      ?: DEFAULT_MAX_FILE_LIST_DEPTH).coerceAtLeast(1)
    val requestedDepth = if (request.has("maxDepth")) {
      request.optInt("maxDepth", depthLimit)
    } else {
      depthLimit
    }
    // Rust already bounded maxDepth; clamp again so a stale or forged decision
    // can never widen the walk.
    val maxDepth = requestedDepth.coerceIn(1, depthLimit)

    val root = sandboxRoot()
    val rootCanonical = root.canonicalFile
    val start = resolveSandboxDirectory(root, normalizedPath)
    val entries = JSONArray()
    val queue = ArrayDeque<SandboxWalk>()
    queue.add(SandboxWalk(start, normalizedPath, 0))
    var visited = 0
    var truncated = false

    while (queue.isNotEmpty() && !truncated) {
      val current = queue.removeFirst()
      if (current.depth >= maxDepth) continue

      val children = current.directory.listFiles() ?: continue
      for (child in children.sortedBy { it.name }) {
        if (visited >= MAX_LISTED_ENTRIES) {
          truncated = true
          break
        }
        visited += 1

        val stat = lstatOrNull(child) ?: continue
        // Symlinks are neither listed nor descended into.
        if (OsConstants.S_ISLNK(stat.st_mode)) continue

        // Never expose a path whose resolved location left the sandbox root.
        if (!isInsideRoot(rootCanonical.path, child.canonicalFile.path)) continue

        val relative = "${current.relative}/${child.name}"
        entries.put(relative)
        if (OsConstants.S_ISDIR(stat.st_mode)) {
          queue.add(SandboxWalk(child, relative, current.depth + 1))
        }
      }
    }

    return JSONObject(decision.toString())
      .put("decision", "allow")
      .put("operation", "file.list")
      .put("path", normalizedPath)
      .put("entries", entries)
      .put("count", entries.length())
      .put("truncated", truncated)
      .put("maxDepth", maxDepth)
      .put("reason", "Permission, approval and path policy allowed the listing.")
      .put("reasonCode", "allowed")
      .put(
        "audit",
        auditFor(
          decision.optJSONObject("audit"),
          request.optString("pluginId", ""),
          "file.list",
          "allow",
          "allowed",
          "files.read",
          normalizedPath,
          0,
          started,
        ),
      )
  }

  private fun performStat(
    decision: JSONObject,
    limits: JSONObject?,
    normalizedPath: String,
    request: JSONObject,
    started: Long,
  ): JSONObject {
    val root = sandboxRoot()
    val rootCanonical = root.canonicalFile
    val target = File(root, normalizedPath)

    if (containsSymlink(root, normalizedPath)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    val listed = lstat(target)

    if (OsConstants.S_ISLNK(listed.st_mode)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    // Refuse special files before opening: opening a FIFO would block.
    if (!OsConstants.S_ISREG(listed.st_mode) && !OsConstants.S_ISDIR(listed.st_mode)) {
      throw ReadDenied(
        "not_a_regular_file",
        "Only regular files and directories can be inspected.",
      )
    }

    val fd = try {
      Os.open(
        target.path,
        OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC,
        0,
      )
    } catch (error: ErrnoException) {
      throw when (error.errno) {
        OsConstants.ELOOP ->
          ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
        OsConstants.ENOENT, OsConstants.ENOTDIR ->
          ReadDenied("file_not_found", "The requested file does not exist.")
        else -> ReadDenied("read_failed", error.message ?: "Unable to open the sandbox file.")
      }
    }

    try {
      val stat = Os.fstat(fd)

      // The opened inode must be the one just listed.
      if (stat.st_dev != listed.st_dev || stat.st_ino != listed.st_ino) {
        throw ReadDenied("path_escape", "The file changed while it was being opened.")
      }

      if (!isInsideRoot(rootCanonical.path, resolvedDescriptorPath(fd))) {
        throw ReadDenied("path_escape", "The resolved path is outside the sandbox root.")
      }

      val type = when {
        OsConstants.S_ISREG(stat.st_mode) -> "file"
        OsConstants.S_ISDIR(stat.st_mode) -> "directory"
        else -> "other"
      }
      // Only relative metadata leaves the process: no absolute path is echoed.
      val modifiedAt = stat.st_mtime * 1000L

      return JSONObject(decision.toString())
        .put("decision", "allow")
        .put("operation", "file.stat")
        .put("path", normalizedPath)
        .put("type", type)
        .put("size", stat.st_size)
        .put("modifiedAt", modifiedAt)
        .put("reason", "Permission, approval and path policy allowed the stat.")
        .put("reasonCode", "allowed")
        .put(
          "audit",
          auditFor(
            decision.optJSONObject("audit"),
            request.optString("pluginId", ""),
            "file.stat",
            "allow",
            "allowed",
            "files.read",
            normalizedPath,
            0,
            started,
          ),
        )
    } finally {
      runCatching { Os.close(fd) }
    }
  }

  private fun performSearch(
    decision: JSONObject,
    limits: JSONObject?,
    normalizedPath: String,
    request: JSONObject,
    started: Long,
  ): JSONObject {
    val query = request.opt("query") as? String
      ?: throw ReadDenied("read_failed", "file.search requires a text query.")

    if (query.isEmpty()) {
      throw ReadDenied("read_failed", "The search query must not be empty.")
    }

    val resultLimit = (limits?.optInt("maxFileSearchResults", DEFAULT_MAX_FILE_SEARCH_RESULTS)
      ?: DEFAULT_MAX_FILE_SEARCH_RESULTS).coerceAtLeast(1)
    val requestedResults = if (request.has("maxResults")) {
      request.optInt("maxResults", resultLimit)
    } else {
      resultLimit
    }
    // Rust already bounded maxResults; clamp again before any file is read.
    val maxResults = requestedResults.coerceIn(1, resultLimit)
    val maxFileBytes = limits?.optLong("maxFileBytes", DEFAULT_MAX_FILE_BYTES)
      ?: DEFAULT_MAX_FILE_BYTES
    val depthLimit = (limits?.optInt("maxFileListDepth", DEFAULT_MAX_FILE_LIST_DEPTH)
      ?: DEFAULT_MAX_FILE_LIST_DEPTH).coerceAtLeast(1)

    val root = sandboxRoot()
    val rootCanonical = root.canonicalFile
    val start = resolveSandboxDirectory(root, normalizedPath)
    val matches = JSONArray()
    val queue = ArrayDeque<SandboxWalk>()
    queue.add(SandboxWalk(start, normalizedPath, 0))
    var visited = 0
    var scannedBytes = 0L
    var truncated = false

    while (queue.isNotEmpty() && matches.length() < maxResults && !truncated) {
      val current = queue.removeFirst()
      if (current.depth >= depthLimit) continue

      val children = current.directory.listFiles() ?: continue
      for (child in children.sortedBy { it.name }) {
        if (visited >= MAX_SEARCH_ENTRIES || scannedBytes >= MAX_SEARCH_SCANNED_BYTES) {
          truncated = true
          break
        }
        visited += 1

        val stat = lstatOrNull(child) ?: continue
        // Symlinks are never followed, listed or searched.
        if (OsConstants.S_ISLNK(stat.st_mode)) continue

        val relative = "${current.relative}/${child.name}"

        if (OsConstants.S_ISDIR(stat.st_mode)) {
          if (!isInsideRoot(rootCanonical.path, child.canonicalFile.path)) continue
          queue.add(SandboxWalk(child, relative, current.depth + 1))
          continue
        }

        if (!OsConstants.S_ISREG(stat.st_mode)) continue
        // Per-file size cap: oversized files are never read.
        if (stat.st_size > maxFileBytes) continue

        val bytes = try {
          readSandboxFile(root, relative, maxFileBytes)
        } catch (error: ReadDenied) {
          when (error.code) {
            "file_not_found", "not_a_regular_file", "file_too_large" -> null
            else -> throw error
          }
        }
        if (bytes == null) continue
        scannedBytes += bytes.size

        // Text files only: reject binary content and invalid UTF-8.
        if (bytes.any { it == 0.toByte() }) continue
        val text = try {
          Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes))
            .toString()
        } catch (error: Exception) {
          continue
        }

        var lineNumber = 0
        for (line in text.lineSequence()) {
          lineNumber += 1
          if (!line.contains(query)) continue
          matches.put(
            JSONObject()
              .put("path", relative)
              .put("line", lineNumber)
              .put("text", line.trim().take(MAX_SEARCH_MATCH_TEXT)),
          )
          if (matches.length() >= maxResults) {
            truncated = true
            break
          }
        }
      }
    }

    return JSONObject(decision.toString())
      .put("decision", "allow")
      .put("operation", "file.search")
      .put("path", normalizedPath)
      .put("matches", matches)
      .put("count", matches.length())
      .put("truncated", truncated)
      .put("reason", "Permission, approval and path policy allowed the search.")
      .put("reasonCode", "allowed")
      .put(
        "audit",
        auditFor(
          decision.optJSONObject("audit"),
          request.optString("pluginId", ""),
          "file.search",
          "allow",
          "allowed",
          "files.read",
          normalizedPath,
          minOf(scannedBytes, Int.MAX_VALUE.toLong()).toInt(),
          started,
        ),
      )
  }

  private fun completeReadFile(response: String, request: JSONObject, promise: Promise) {
    val started = System.currentTimeMillis()
    val envelope = runCatching { JSONObject(response) }.getOrElse { error ->
      promise.reject("SANDBOX_INVALID_RESPONSE", error.message, error)
      return
    }

    if (!envelope.optBoolean("ok", false)) {
      val error = envelope.optJSONObject("error")
      promise.reject(
        error?.optString("code") ?: "SANDBOX_POLICY_FAILED",
        error?.optString("message") ?: "Sandbox policy call failed.",
        null,
      )
      return
    }

    val decision = envelope.optJSONObject("result")

    if (decision == null) {
      promise.reject("SANDBOX_INVALID_RESPONSE", "Sandbox policy returned no decision.", null)
      return
    }

    if (decision.optString("decision") != "allow") {
      promise.resolve(response)
      return
    }

    val normalizedPath = decision.optString("normalizedResource")
    if (normalizedPath.isEmpty()) {
      promise.reject(
        "SANDBOX_INVALID_RESPONSE",
        "Sandbox allowed a read without an authorized resource.",
        null,
      )
      return
    }

    val limits = decision.optJSONObject("limits")
    val maxFileBytes = limits?.optLong("maxFileBytes", DEFAULT_MAX_FILE_BYTES)
      ?: DEFAULT_MAX_FILE_BYTES
    val audit = decision.optJSONObject("audit")

    try {
      val root = appContext.reactContext?.applicationContext?.filesDir
        ?: throw ReadDenied("sandbox_unavailable", "No app-private files directory is available.")

      val bytes = readSandboxFile(root, normalizedPath, maxFileBytes)

      if (bytes.any { it == 0.toByte() }) {
        throw ReadDenied("binary_file", "Binary files are not readable through the sandbox.")
      }

      val content = try {
        Charsets.UTF_8.newDecoder()
          .onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT)
          .decode(ByteBuffer.wrap(bytes))
          .toString()
      } catch (error: Exception) {
        throw ReadDenied("invalid_encoding", "The file is not valid UTF-8 text.")
      }

      val result = JSONObject(decision.toString())
        .put("decision", "allow")
        .put("operation", "file.read")
        .put("path", normalizedPath)
        .put("content", content)
        .put("bytesRead", bytes.size)
        .put("reason", "Permission, approval and path policy allowed the read.")
        .put("reasonCode", "allowed")
        .put(
          "audit",
          auditFor(
            audit,
            request.optString("pluginId", ""),
            "file.read",
            "allow",
            "allowed",
            "files.read",
            normalizedPath,
            bytes.size,
            started,
          ),
        )

      promise.resolve(
        JSONObject()
          .put("id", envelope.optString("id"))
          .put("ok", true)
          .put("result", result)
          .toString(),
      )
    } catch (error: ReadDenied) {
      promise.resolve(
        deniedFileResponse(
          envelope,
          decision,
          request,
          "file.read",
          "files.read",
          error.code,
          error.message ?: error.code,
          started,
        ),
      )
    } catch (error: Exception) {
      promise.resolve(
        deniedFileResponse(
          envelope,
          decision,
          request,
          "file.read",
          "files.read",
          "read_failed",
          error.message ?: "The bounded file read failed.",
          started,
        ),
      )
    }
  }

  // ---------------------------------------------------------------------------
  // Mediated network fetch
  // ---------------------------------------------------------------------------

  /**
   * One mediated HTTPS fetch. Rust authorizes the URL, the approval and every
   * resolved address; this boundary only performs the bounded request.
   */
  private fun networkFetchOnWorker(rawRequest: String, promise: Promise) {
    val started = System.currentTimeMillis()
    val request = try {
      JSONObject(rawRequest)
    } catch (error: Exception) {
      promise.reject("SANDBOX_INVALID_JSON", error.message, error)
      return
    }

    val manifest = request.optJSONObject("manifest")
    if (manifest == null) {
      promise.reject("SANDBOX_INVALID_REQUEST", "networkFetch requires a manifest object.", null)
      return
    }

    val pluginId = request.optString("pluginId")
    val manifestPluginId = manifest.optString("pluginId")
    if (pluginId.isNotEmpty() && pluginId != manifestPluginId) {
      promise.reject(
        "SANDBOX_PLUGIN_MISMATCH",
        "The request pluginId does not match the manifest.",
        null,
      )
      return
    }

    val url = request.opt("url") as? String
    if (url.isNullOrEmpty()) {
      promise.reject("SANDBOX_INVALID_REQUEST", "networkFetch requires a URL.", null)
      return
    }

    val methodValue = request.opt("method")
    if (methodValue != null && methodValue != JSONObject.NULL && methodValue !is String) {
      promise.reject("SANDBOX_INVALID_REQUEST", "method must be a string.", null)
      return
    }
    val method = ((methodValue as? String) ?: "GET").trim().uppercase(Locale.ROOT)
    if (method !in NETWORK_METHODS) {
      promise.reject(
        "SANDBOX_INVALID_REQUEST",
        "method must be one of: ${NETWORK_METHODS.joinToString(", ")}.",
        null,
      )
      return
    }

    val bodyValue = request.opt("body")
    if (bodyValue != null && bodyValue != JSONObject.NULL && bodyValue !is String) {
      promise.reject("SANDBOX_INVALID_REQUEST", "body must be a UTF-8 string.", null)
      return
    }
    val body = bodyValue as? String
    if (body != null && (method == "GET" || method == "HEAD")) {
      promise.resolve(
        deniedNetworkResponse(
          envelope = null,
          decision = null,
          pluginId = pluginId,
          url = url,
          code = "body_not_allowed",
          message = "$method requests must not carry a body.",
          started = started,
        ),
      )
      return
    }
    val bodyBytes = body?.toByteArray(Charsets.UTF_8)
    // The body hash is computed here, by the trusted host, never by the
    // plugin: Rust binds the approval to <url>#<hash>.
    val bodyHash = bodyBytes?.let { sha256Hex(it) }

    val headersValue = request.opt("headers")
    if (headersValue != null && headersValue != JSONObject.NULL && headersValue !is JSONObject) {
      promise.reject("SANDBOX_INVALID_REQUEST", "headers must be an object of string values.", null)
      return
    }
    val headers = parseHeaders(headersValue as? JSONObject)
    if (headers == null) {
      promise.reject("SANDBOX_INVALID_REQUEST", "headers must be an object of string values.", null)
      return
    }

    val granted = request.optJSONArray("grantedPermissions") ?: JSONArray()
    val approval = request.optJSONObject("approval")

    fun paramsFor(resource: JSONObject): JSONObject = JSONObject()
      .put("manifest", manifest)
      .put("operation", "network.request")
      .put("grantedPermissions", granted)
      .put("resource", resource)
      .apply { approval?.let { put("approval", it) } }

    // 1. Rust authorizes URL, allowlist, approval and method before any socket
    //    is opened. A denial is returned to the caller unchanged.
    val initial = try {
      authorizeBlocking(
        paramsFor(
          JSONObject()
            .put("url", url)
            .put("method", method)
            .apply { bodyHash?.let { put("bodyHash", it) } },
        ),
      )
    } catch (error: AuthorizeFailure) {
      promise.reject(error.code, error.message, null)
      return
    } catch (error: InterruptedException) {
      promise.reject("SANDBOX_SHUT_DOWN", "Sandbox was shut down before the call completed.", null)
      return
    } catch (error: Exception) {
      promise.reject("SANDBOX_INVALID_RESPONSE", error.message, error)
      return
    }

    if (!initial.optBoolean("ok", false)) {
      val error = initial.optJSONObject("error")
      promise.reject(
        error?.optString("code") ?: "SANDBOX_POLICY_FAILED",
        error?.optString("message") ?: "Sandbox policy call failed.",
        null,
      )
      return
    }

    val decision = initial.optJSONObject("result")
    if (decision == null) {
      promise.reject("SANDBOX_INVALID_RESPONSE", "Sandbox policy returned no decision.", null)
      return
    }

    if (decision.optString("decision") != "allow") {
      promise.resolve(initial.toString())
      return
    }

    val normalizedUrl = decision.optString("normalizedResource")
    if (normalizedUrl.isEmpty()) {
      promise.reject(
        "SANDBOX_INVALID_RESPONSE",
        "Sandbox allowed a fetch without an authorized URL.",
        null,
      )
      return
    }

    // 2. Kotlin enforces the header policy after Rust allowed the URL. The
    //    plugin can never supply credentials or hop-by-hop headers.
    val filtered = SafeHeaders.filter(headers)
    if (filtered.denied.isNotEmpty()) {
      promise.resolve(
        deniedNetworkResponse(
          envelope = initial,
          decision = decision,
          pluginId = pluginId,
          url = normalizedUrl,
          code = "header_not_allowed",
          message = "Request headers are not allowed: ${filtered.denied.joinToString(", ")}",
          started = started,
        ),
      )
      return
    }

    val limits = decision.optJSONObject("limits")
    val policy = NetworkPolicy(
      maxRedirects = limits?.optInt("maxNetworkRedirects", DEFAULT_MAX_NETWORK_REDIRECTS)
        ?: DEFAULT_MAX_NETWORK_REDIRECTS,
      maxResponseBytes = limits?.optLong(
        "maxNetworkResponseBytes",
        DEFAULT_MAX_NETWORK_RESPONSE_BYTES,
      ) ?: DEFAULT_MAX_NETWORK_RESPONSE_BYTES,
      timeoutMs = limits?.optLong("networkTimeoutMs", DEFAULT_NETWORK_TIMEOUT_MS)
        ?: DEFAULT_NETWORK_TIMEOUT_MS,
      maxUrlBytes = limits?.optInt("maxNetworkUrlBytes", DEFAULT_MAX_NETWORK_URL_BYTES)
        ?: DEFAULT_MAX_NETWORK_URL_BYTES,
      allowedContentTypes = allowedContentTypes(limits),
    )

    // Every hop and every resolved address goes back through Rust. The
    // approval is forwarded unchanged: Rust binds it to the exact URL (and
    // body hash), so a hop it does not cover is denied.
    val authorizer = NetworkAuthorizer { hopUrl, hopMethod, hopBodyHash, resolved ->
      val resource = JSONObject().put("url", hopUrl).put("method", hopMethod)
      if (hopBodyHash != null) resource.put("bodyHash", hopBodyHash)
      if (resolved != null) {
        val array = JSONArray()
        for (entry in resolved) array.put(entry)
        resource.put("resolvedAddresses", array)
      }

      val envelope = try {
        authorizeBlocking(paramsFor(resource), NETWORK_REAUTHORIZE_TIMEOUT_MS)
      } catch (error: AuthorizeFailure) {
        throw NetworkDenied(error.code, error.message ?: error.code, hopUrl)
      } catch (error: InterruptedException) {
        throw NetworkDenied("SANDBOX_SHUT_DOWN", "Sandbox was shut down.", hopUrl)
      }

      if (!envelope.optBoolean("ok", false)) {
        val error = envelope.optJSONObject("error")
        throw NetworkDenied(
          error?.optString("code") ?: "SANDBOX_POLICY_FAILED",
          error?.optString("message") ?: "Sandbox policy call failed.",
          hopUrl,
        )
      }

      val hopDecision = envelope.optJSONObject("result")
        ?: throw NetworkDenied(
          "SANDBOX_INVALID_RESPONSE",
          "Sandbox policy returned no decision.",
          hopUrl,
        )

      AuthorizedNetwork(
        allowed = hopDecision.optString("decision") == "allow",
        normalizedUrl = hopDecision.optString("normalizedResource").ifEmpty { hopUrl },
        reasonCode = hopDecision.optString("reasonCode"),
        reason = hopDecision.optString("reason"),
      )
    }

    val networkRequest = NetworkRequest(
      url = normalizedUrl,
      method = method,
      body = bodyBytes,
      bodyHash = bodyHash,
      contentType = filtered.forwarded["content-type"]?.toMediaTypeOrNull(),
      headers = filtered.forwarded,
    )

    try {
      val response = MediatedNetworkFetch(authorizer).execute(networkRequest, policy)
      promise.resolve(networkAllowedResponse(initial, decision, pluginId, response, started))
    } catch (error: Exception) {
      val denial = networkDenial(error)
      val (code, message, at) = when {
        denial != null -> Triple(denial.code, denial.message ?: denial.code, denial.url)
        error is InterruptedIOException ->
          Triple("timeout", "The network request timed out.", normalizedUrl)
        error is UnknownHostException ->
          Triple("dns_failed", error.message ?: "The host could not be resolved.", normalizedUrl)
        error is SSLException ->
          Triple("tls_failed", error.message ?: "The TLS handshake failed.", normalizedUrl)
        else -> Triple(
          "request_failed",
          error.message ?: "The network request failed.",
          normalizedUrl,
        )
      }
      promise.resolve(
        deniedNetworkResponse(
          initial, decision, pluginId, at ?: normalizedUrl, code, message, started,
        ),
      )
    }
  }

  /** Finds a [NetworkDenied] even when OkHttp wrapped it in a route exception. */
  private fun networkDenial(error: Throwable): NetworkDenied? {
    var current: Throwable? = error
    var depth = 0
    while (current != null && depth < 8) {
      if (current is NetworkDenied) return current
      current = current.cause
      depth += 1
    }
    return null
  }

  private fun allowedContentTypes(limits: JSONObject?): Set<String> {
    val array = limits?.optJSONArray("allowedNetworkContentTypes")
      ?: return DEFAULT_ALLOWED_NETWORK_CONTENT_TYPES
    val types = linkedSetOf<String>()
    for (index in 0 until array.length()) {
      val value = array.optString(index)
      if (value.isNotEmpty()) types += value
    }
    return if (types.isEmpty()) DEFAULT_ALLOWED_NETWORK_CONTENT_TYPES else types
  }

  /** Copies header names and string values; null when any value is not a string. */
  private fun parseHeaders(headers: JSONObject?): Map<String, String>? {
    if (headers == null) return emptyMap()
    val parsed = linkedMapOf<String, String>()
    val names = headers.keys()
    while (names.hasNext()) {
      val name = names.next()
      val value = headers.opt(name)
      if (value !is String) return null
      parsed[name] = value
    }
    return parsed
  }

  private fun networkAllowedResponse(
    envelope: JSONObject,
    decision: JSONObject,
    pluginId: String,
    response: NetworkResponse,
    started: Long,
  ): String {
    val headers = JSONObject()
    for ((name, values) in response.headers) {
      headers.put(name, values.joinToString(", "))
    }

    val result = JSONObject(decision.toString())
      .put("decision", "allow")
      .put("operation", "network.request")
      .put("url", response.url)
      .put("status", response.status)
      .put("headers", headers)
      .put("body", response.body)
      .put("bytesRead", response.bytesRead)
      .put("redirects", response.redirects)
      .put("reason", "Permission, approval, URL and address policy allowed the fetch.")
      .put("reasonCode", "allowed")
      .put(
        "audit",
        auditFor(
          decision.optJSONObject("audit"),
          pluginId,
          "network.request",
          "allow",
          "allowed",
          "network.access",
          response.url,
          minOf(response.bytesRead, Int.MAX_VALUE.toLong()).toInt(),
          started,
        ),
      )

    return JSONObject()
      .put("id", envelope.optString("id"))
      .put("ok", true)
      .put("result", result)
      .toString()
  }

  private fun deniedNetworkResponse(
    envelope: JSONObject?,
    decision: JSONObject?,
    pluginId: String,
    url: String?,
    code: String,
    message: String,
    started: Long,
  ): String {
    val result = if (decision != null) JSONObject(decision.toString()) else JSONObject()
    result
      .put("decision", "deny")
      .put("operation", "network.request")
      .put("permission", "network.access")
      .put("normalizedResource", url ?: JSONObject.NULL)
      .put("policyVersion", decision?.optInt("policyVersion", 3) ?: 3)
      .put("reason", message)
      .put("reasonCode", code)
      .put(
        "audit",
        auditFor(
          decision?.optJSONObject("audit"),
          pluginId,
          "network.request",
          "deny",
          code,
          "network.access",
          url,
          0,
          started,
        ),
      )

    return JSONObject()
      .put("id", envelope?.optString("id") ?: "")
      .put("ok", true)
      .put("result", result)
      .toString()
  }

  private fun deniedFileResponse(
    envelope: JSONObject,
    decision: JSONObject,
    request: JSONObject,
    operation: String,
    permission: String,
    code: String,
    message: String,
    started: Long,
  ): String {
    val normalizedPath = decision.optString("normalizedResource").takeIf { it.isNotEmpty() }
    val audit = decision.optJSONObject("audit")
    val result = JSONObject(decision.toString())
      .put("decision", "deny")
      .put("operation", operation)
      .put("normalizedResource", normalizedPath ?: JSONObject.NULL)
      .put("reason", message)
      .put("reasonCode", code)
      .put(
        "audit",
        auditFor(
          audit,
          request.optString("pluginId", ""),
          operation,
          "deny",
          code,
          permission,
          normalizedPath,
          0,
          started,
        ),
      )

    return JSONObject()
      .put("id", envelope.optString("id"))
      .put("ok", true)
      .put("result", result)
      .toString()
  }

  private fun auditFor(
    original: JSONObject?,
    pluginId: String,
    operation: String,
    decision: String,
    reasonCode: String,
    permission: String?,
    resource: String?,
    bytes: Int,
    started: Long,
  ): JSONObject {
    val now = System.currentTimeMillis()
    return JSONObject()
      .put("id", original?.optString("id", "")?.takeIf { it.isNotEmpty() } ?: "audit-$now")
      .put("at", original?.optLong("at", now) ?: now)
      .put("pluginId", pluginId)
      .put("operation", operation)
      .put("decision", decision)
      .put("reasonCode", reasonCode)
      .put("permission", permission ?: JSONObject.NULL)
      .put("resourceHash", resource?.let { fnv1a64(it) } ?: JSONObject.NULL)
      .put("bytes", bytes)
      .put(
        "durationMs",
        (original?.optLong("durationMs", 0) ?: 0) + (System.currentTimeMillis() - started),
      )
      .put("policyVersion", original?.optInt("policyVersion", 3) ?: 3)
      .put(
        "requestId",
        original?.optString("requestId", "")?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL,
      )
  }

  private fun containsSymlink(root: File, relativePath: String): Boolean {
    var current = root

    for (segment in relativePath.split('/')) {
      if (segment.isEmpty()) continue
      current = File(current, segment)
      if (Files.isSymbolicLink(current.toPath())) {
        return true
      }
    }

    return false
  }

  /**
   * Opens [relativePath] under [root] exactly once and validates the opened
   * descriptor rather than the path string: no symlink on the final component,
   * regular file, size cap, and canonical containment of the inode that will be
   * read. Swapping a path component between a check and the read can no longer
   * redirect the read outside the sandbox root.
   */
  private fun readSandboxFile(root: File, relativePath: String, maxBytes: Long): ByteArray {
    val rootCanonical = root.canonicalFile
    val target = File(root, relativePath)

    if (containsSymlink(root, relativePath)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    // Identity of the path as listed WITHOUT following its final component.
    val listed = try {
      Os.lstat(target.path)
    } catch (error: ErrnoException) {
      throw when (error.errno) {
        OsConstants.ENOENT, OsConstants.ENOTDIR ->
          ReadDenied("file_not_found", "The requested file does not exist.")
        else -> ReadDenied("read_failed", error.message ?: "Unable to inspect the sandbox file.")
      }
    }

    if (OsConstants.S_ISLNK(listed.st_mode)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    ParcelFileDescriptor.open(target, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      val stat = Os.fstat(descriptor.fileDescriptor)

      // The opened inode must be the one just listed: a path swapped between
      // the check and the open is denied here.
      if (stat.st_dev != listed.st_dev || stat.st_ino != listed.st_ino) {
        throw ReadDenied("path_escape", "The file changed while it was being opened.")
      }

      // /proc/self/fd names the file actually opened, every component resolved.
      val openedPath = Os.readlink("/proc/self/fd/${descriptor.fd}")
      val rootPath = rootCanonical.path

      if (openedPath != rootPath && !openedPath.startsWith(rootPath + File.separator)) {
        throw ReadDenied("path_escape", "The resolved path is outside the sandbox root.")
      }

      if (!OsConstants.S_ISREG(stat.st_mode)) {
        throw ReadDenied("not_a_regular_file", "Only regular files can be read.")
      }

      if (stat.st_size > maxBytes) {
        throw ReadDenied(
          "file_too_large",
          "The file is ${stat.st_size} bytes; the limit is $maxBytes.",
        )
      }

      return readBounded(descriptor.fileDescriptor, maxBytes)
    }
  }

  private fun readBounded(fd: FileDescriptor, maxBytes: Long): ByteArray {
    val output = ByteArrayOutputStream()
    val chunk = ByteArray(8 * 1024)
    var total = 0L

    while (true) {
      val read = try {
        Os.read(fd, chunk, 0, chunk.size)
      } catch (_: InterruptedException) {
        // EINTR: the read did not consume anything, so retry.
        continue
      }
      if (read <= 0) break
      total += read
      if (total > maxBytes) {
        throw ReadDenied(
          "file_too_large",
          "The file exceeded the $maxBytes byte read limit.",
        )
      }
      output.write(chunk, 0, read)
    }

    return output.toByteArray()
  }

  private fun sandboxRoot(): File =
    appContext.reactContext?.applicationContext?.filesDir
      ?: throw ReadDenied("sandbox_unavailable", "No app-private files directory is available.")

  private fun isInsideRoot(rootPath: String, path: String): Boolean =
    path == rootPath || path.startsWith(rootPath + File.separator)

  /** /proc/self/fd names the file actually opened, every component resolved. */
  private fun resolvedDescriptorPath(fd: FileDescriptor): String =
    ParcelFileDescriptor.dup(fd).use { duplicate ->
      Os.readlink("/proc/self/fd/${duplicate.fd}")
    }

  private fun lstat(target: File): StructStat =
    try {
      Os.lstat(target.path)
    } catch (error: ErrnoException) {
      throw when (error.errno) {
        OsConstants.ENOENT, OsConstants.ENOTDIR ->
          ReadDenied("file_not_found", "The requested file does not exist.")
        else -> ReadDenied("read_failed", error.message ?: "Unable to inspect the sandbox file.")
      }
    }

  private fun lstatOrNull(target: File): StructStat? =
    try {
      Os.lstat(target.path)
    } catch (error: ErrnoException) {
      when (error.errno) {
        OsConstants.ENOENT, OsConstants.ENOTDIR -> null
        else -> throw ReadDenied(
          "read_failed",
          error.message ?: "Unable to inspect the sandbox file.",
        )
      }
    }

  /**
   * Resolves a directory under [root] for list/search: every component is
   * checked for symlinks, the final component must be a real directory, and the
   * canonical path must stay inside the sandbox root.
   */
  private fun resolveSandboxDirectory(root: File, relativePath: String): File {
    val rootCanonical = root.canonicalFile
    val target = File(root, relativePath)

    if (containsSymlink(root, relativePath)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    val listed = lstat(target)

    if (OsConstants.S_ISLNK(listed.st_mode)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    if (!OsConstants.S_ISDIR(listed.st_mode)) {
      throw ReadDenied("read_failed", "The requested path is not a directory.")
    }

    val canonical = target.canonicalFile
    if (!isInsideRoot(rootCanonical.path, canonical.path)) {
      throw ReadDenied("path_escape", "The resolved path is outside the sandbox root.")
    }

    return target
  }

  /**
   * Writes [content] to [relativePath] under [root], the app-private files
   * directory only. Every path component is checked for symlinks, the file is
   * created fresh with O_CREAT|O_EXCL|O_NOFOLLOW in the target's own directory,
   * fsynced, and atomically renamed over the target. The renamed inode is
   * verified against the descriptor that was written, so a swapped path cannot
   * redirect the write.
   */
  private fun writeSandboxFile(
    root: File,
    relativePath: String,
    content: ByteArray,
    maxBytes: Long,
  ): Int {
    if (content.size.toLong() > maxBytes) {
      throw ReadDenied("file_too_large", "The content exceeds the $maxBytes byte limit.")
    }

    val rootCanonical = root.canonicalFile
    val target = File(root, relativePath)

    if (containsSymlink(root, relativePath)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    val existing = lstatOrNull(target)
    if (existing != null) {
      if (OsConstants.S_ISLNK(existing.st_mode)) {
        throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
      }
      if (!OsConstants.S_ISREG(existing.st_mode)) {
        throw ReadDenied("not_a_regular_file", "Only regular files can be written.")
      }
    }

    val parent = target.parentFile
      ?: throw ReadDenied("path_escape", "The target has no parent directory.")

    val parentCanonical = parent.canonicalFile
    if (!isInsideRoot(rootCanonical.path, parentCanonical.path)) {
      throw ReadDenied("path_escape", "The target directory is outside the sandbox root.")
    }

    val parentListed = lstatOrNull(parent)
      ?: throw ReadDenied("file_not_found", "The target directory does not exist.")
    if (!OsConstants.S_ISDIR(parentListed.st_mode)) {
      throw ReadDenied("file_not_found", "The target directory does not exist.")
    }

    // Pin the directory identity while the temporary file is created in it.
    val directoryFd = try {
      Os.open(
        parent.path,
        OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or
          OsConstants.O_CLOEXEC or OsConstants.O_NONBLOCK,
        0,
      )
    } catch (error: ErrnoException) {
      throw when (error.errno) {
        OsConstants.ELOOP ->
          ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
        OsConstants.ENOENT, OsConstants.ENOTDIR ->
          ReadDenied("file_not_found", "The target directory does not exist.")
        else -> ReadDenied(
          "read_failed",
          error.message ?: "Unable to open the target directory.",
        )
      }
    }

    try {
      val directoryStat = Os.fstat(directoryFd)
      if (!OsConstants.S_ISDIR(directoryStat.st_mode)) {
        throw ReadDenied("file_not_found", "The target directory does not exist.")
      }
      if (directoryStat.st_dev != parentListed.st_dev ||
        directoryStat.st_ino != parentListed.st_ino
      ) {
        throw ReadDenied("path_escape", "The target directory changed while it was being opened.")
      }
      if (resolvedDescriptorPath(directoryFd) != parentCanonical.path) {
        throw ReadDenied("path_escape", "The target directory is outside the sandbox root.")
      }

      val tempPath = File(parent, ".orbit-write-${java.util.UUID.randomUUID()}").path
      var tempFd: FileDescriptor? = null
      var moved = false

      try {
        val fd = try {
          Os.open(
            tempPath,
            OsConstants.O_WRONLY or OsConstants.O_CREAT or OsConstants.O_EXCL or
              OsConstants.O_NOFOLLOW or OsConstants.O_CLOEXEC,
            TEMP_FILE_MODE,
          )
        } catch (error: ErrnoException) {
          throw ReadDenied(
            "read_failed",
            error.message ?: "Unable to create the temporary file.",
          )
        }
        tempFd = fd

        val tempStat = Os.fstat(fd)
        if (!OsConstants.S_ISREG(tempStat.st_mode)) {
          throw ReadDenied("not_a_regular_file", "The temporary file is not a regular file.")
        }
        if (!resolvedDescriptorPath(fd).startsWith(parentCanonical.path + File.separator)) {
          throw ReadDenied("path_escape", "The temporary file is outside the target directory.")
        }

        var offset = 0
        while (offset < content.size) {
          try {
            val count = Os.write(fd, content, offset, content.size - offset)
            if (count <= 0) {
              throw ReadDenied("read_failed", "Unable to write the file.")
            }
            offset += count
          } catch (error: ErrnoException) {
            // EINTR: the write did not consume anything, so retry.
            if (error.errno != OsConstants.EINTR) throw error
          }
        }

        Os.fsync(fd)
        Os.close(fd)
        tempFd = null

        // The target may have been swapped for a symlink after the first check.
        val current = lstatOrNull(target)
        if (current != null) {
          if (OsConstants.S_ISLNK(current.st_mode)) {
            throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
          }
          if (!OsConstants.S_ISREG(current.st_mode)) {
            throw ReadDenied("not_a_regular_file", "Only regular files can be written.")
          }
        }

        // The directory must still be the one pinned before the rename.
        val currentParent = lstatOrNull(parent)
        if (currentParent == null ||
          currentParent.st_dev != directoryStat.st_dev ||
          currentParent.st_ino != directoryStat.st_ino
        ) {
          throw ReadDenied("path_escape", "The target directory changed during the write.")
        }

        // The temporary file lives in the same directory, so this rename never
        // crosses directories.
        Os.rename(tempPath, target.path)
        moved = true

        val renamed = lstatOrNull(target)
        if (renamed == null ||
          renamed.st_dev != tempStat.st_dev ||
          renamed.st_ino != tempStat.st_ino
        ) {
          throw ReadDenied("path_escape", "The target changed while it was being written.")
        }

        return offset
      } catch (error: ErrnoException) {
        throw ReadDenied("read_failed", error.message ?: "The file write failed.")
      } finally {
        tempFd?.let { runCatching { Os.close(it) } }
        if (!moved) {
          runCatching { Os.remove(tempPath) }
        }
      }
    } finally {
      runCatching { Os.close(directoryFd) }
    }
  }

  private fun sha256Hex(bytes: ByteArray): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
    val builder = StringBuilder(digest.size * 2)
    for (byte in digest) {
      builder.append("%02x".format(byte.toInt() and 0xff))
    }
    return builder.toString()
  }

  /** Matches the Rust core's FNV-1a64 so host and native audit hashes agree. */
  private fun fnv1a64(value: String): String {
    var hash = 0xCBF29CE484222325uL
    for (byte in value.toByteArray(Charsets.UTF_8)) {
      hash = (hash xor byte.toUByte().toULong()) * 0x100000001B3uL
    }
    return "%016x".format(hash.toLong())
  }

  /** One directory in a bounded walk; [relative] is always sandbox-root relative. */
  private data class SandboxWalk(val directory: File, val relative: String, val depth: Int)

  private class ReadDenied(val code: String, message: String) : Exception(message)
}
