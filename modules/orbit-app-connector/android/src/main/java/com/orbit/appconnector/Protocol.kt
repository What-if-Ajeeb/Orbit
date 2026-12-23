package com.orbit.appconnector

import org.json.JSONObject

/** One stable JSON envelope for every bridge call. */
internal fun okEnvelope(data: JSONObject): String =
  JSONObject().put("ok", true).put("data", data).toString()

internal fun errorEnvelope(code: String, message: String): String =
  JSONObject()
    .put("ok", false)
    .put(
      "error",
      JSONObject()
        .put("code", code)
        .put("message", message),
    )
    .toString()
