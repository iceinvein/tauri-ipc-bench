mod commands;
mod fixtures;
mod protocols;

pub fn run() {
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol(protocols::image::SCHEME, |ctx, req, resp| {
            protocols::image::handle_async(ctx, req, resp)
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_image_base64,
            commands::get_image_bytes,
            commands::stream_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
