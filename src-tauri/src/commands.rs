use base64::Engine;

use crate::fixtures;

/// Path A (base64 over invoke). Returns a `data:` URL string.
#[tauri::command]
pub fn get_image_base64(id: String) -> Result<String, String> {
    let f = fixtures::get(&id).ok_or_else(|| "unknown fixture".to_string())?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(f.bytes);
    Ok(format!("data:{};base64,{}", f.mime, b64))
}

/// Path A2 (raw bytes over invoke). Returns `ipc::Response` DIRECTLY (not wrapped
/// in a Result): wrapping it in `Result<Response, _>` makes Tauri JSON-serialize
/// the value, which delivers the bytes to JS as a number array instead of an
/// ArrayBuffer (defeating the raw-bytes path this benchmark is measuring). An
/// unknown id yields an empty response; the frontend only requests valid ids.
#[tauri::command]
pub fn get_image_bytes(id: String) -> tauri::ipc::Response {
    let bytes = fixtures::get(&id)
        .map(|f| f.bytes.to_vec())
        .unwrap_or_default();
    tauri::ipc::Response::new(bytes)
}

/// Path C (channel streaming). Sends raw byte chunks in order.
#[tauri::command]
pub fn stream_image(
    id: String,
    on_chunk: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> Result<(), String> {
    let f = fixtures::get(&id).ok_or_else(|| "unknown fixture".to_string())?;
    for chunk in f.bytes.chunks(64 * 1024) {
        on_chunk
            .send(tauri::ipc::InvokeResponseBody::Raw(chunk.to_vec()))
            .map_err(|e| e.to_string())?;
    }
    // End-of-stream sentinel: an empty chunk signals the frontend that all data
    // has been sent. Channel delivery to JS is async and can outlive the
    // invoke() promise, so the frontend must wait for this, not for invoke().
    on_chunk
        .send(tauri::ipc::InvokeResponseBody::Raw(Vec::new()))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_url_has_correct_prefix_and_decodes_to_fixture() {
        let url = get_image_base64("small".into()).unwrap();
        assert!(url.starts_with("data:image/webp;base64,"));
        let b64 = url.strip_prefix("data:image/webp;base64,").unwrap();
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .unwrap();
        assert_eq!(decoded, fixtures::get("small").unwrap().bytes);
    }

    #[test]
    fn base64_unknown_id_errors() {
        assert!(get_image_base64("nope".into()).is_err());
    }

    #[test]
    fn stream_reassembles_to_exact_fixture_bytes() {
        use std::sync::{Arc, Mutex};
        let acc: Arc<Mutex<Vec<u8>>> = Arc::new(Mutex::new(Vec::new()));
        let acc2 = acc.clone();
        let channel = tauri::ipc::Channel::new(move |body: tauri::ipc::InvokeResponseBody| {
            if let tauri::ipc::InvokeResponseBody::Raw(bytes) = body {
                acc2.lock().unwrap().extend_from_slice(&bytes);
            }
            Ok(())
        });
        stream_image("medium".into(), channel).unwrap();
        let got = acc.lock().unwrap().clone();
        assert_eq!(got, fixtures::get("medium").unwrap().bytes);
    }
}
