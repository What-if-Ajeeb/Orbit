#[cfg(target_os = "android")]
use super::*;

#[cfg(target_os = "android")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_com_orbit_sandbox_SandboxNative_nativeDispatch<'caller>(
    mut unowned_env: jni::EnvUnowned<'caller>,
    _class: jni::objects::JClass<'caller>,
    input: jni::objects::JString<'caller>,
) -> jni::objects::JString<'caller> {
    let outcome = unowned_env.with_env(|env| -> Result<jni::objects::JString<'_>, jni::errors::Error> {
        let request: String = input.to_string();
        let response = std::panic::catch_unwind(|| dispatch_json(&request)).unwrap_or_else(|_| {
            error_response("", "native_panic", "Sandbox core recovered from a panic.")
        });
        jni::objects::JString::from_str(env, response)
    });
    outcome.resolve::<jni::errors::ThrowRuntimeExAndDefault>()
}
