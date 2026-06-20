use tauri::http::{Request, Response, StatusCode};

use crate::fixtures;

pub const SCHEME: &str = "bench-img";

/// Synchronous worker; pure and unit-testable.
fn handle_internal(request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_matches('/').to_string();
    let Some(f) = fixtures::get(&id) else {
        return error_response(StatusCode::NOT_FOUND, "unknown fixture");
    };
    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", f.mime)
        .header("Cache-Control", "private, max-age=31536000, immutable")
        .header("Access-Control-Allow-Origin", "*")
        .body(f.bytes.to_vec())
        .unwrap_or_else(|_| error_response(StatusCode::INTERNAL_SERVER_ERROR, "build failed"))
}

/// Handler entry point for `register_asynchronous_uri_scheme_protocol`.
/// Spawns a thread so the read stays off the WebView IPC thread.
pub fn handle_async(
    _ctx: tauri::UriSchemeContext<'_, impl tauri::Runtime>,
    request: Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    std::thread::spawn(move || {
        responder.respond(handle_internal(request));
    });
}

fn error_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Content-Type", "text/plain")
        .body(msg.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(b"error".to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(path: &str) -> Request<Vec<u8>> {
        Request::builder()
            .uri(format!("bench-img://localhost{path}"))
            .body(Vec::new())
            .unwrap()
    }

    #[test]
    fn serves_known_fixture_as_raw_bytes_with_mime() {
        let resp = handle_internal(req("/small"));
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(resp.headers()["Content-Type"], "image/webp");
        assert_eq!(resp.body(), fixtures::get("small").unwrap().bytes);
    }

    #[test]
    fn sets_immutable_cache_header() {
        let resp = handle_internal(req("/medium"));
        assert_eq!(
            resp.headers()["Cache-Control"],
            "private, max-age=31536000, immutable"
        );
    }

    #[test]
    fn unknown_fixture_is_404() {
        let resp = handle_internal(req("/nope"));
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }
}
