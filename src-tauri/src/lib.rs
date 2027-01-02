use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Files that Finder, Explorer or a Linux file manager asked us to open before the window was ready to receive them.
#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

/// Called by the page once it has loaded: returns (and clears) the files to open.
#[tauri::command]
fn take_pending_files(state: tauri::State<PendingFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

/// Set once the page has dealt with unsaved work (saved, discarded or there was none).
#[derive(Default)]
struct QuitAllowed(AtomicBool);

/// The page answers a quit request: really quit now.
#[tauri::command]
fn quit_now(app: tauri::AppHandle, state: tauri::State<QuitAllowed>) {
    state.0.store(true, Ordering::SeqCst);
    app.exit(0);
}

/// Put a figure on the clipboard for other apps: PDF first (vector, what Word, PowerPoint and Keynote
/// take when it is there), then a PNG. The body holds the PDF followed by the PNG; the "pdf-length"
/// header says where one ends. Other systems use the browser's own clipboard instead.
#[tauri::command]
fn copy_figure(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("no figure".into());
    };
    let split = request.headers().get("pdf-length").and_then(|v| v.to_str().ok()?.parse().ok());
    let (pdf, png) = split.and_then(|n: usize| body.split_at_checked(n)).ok_or("bad figure length")?;
    write_figure(pdf, png)
}

#[cfg(target_os = "macos")]
fn write_figure(pdf: &[u8], png: &[u8]) -> Result<(), String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePDF, NSPasteboardTypePNG};
    use objc2_foundation::NSData;
    let board = NSPasteboard::generalPasteboard();
    board.clearContents();
    // SAFETY: both are constant strings that AppKit exports
    let (as_pdf, as_png) = unsafe { (NSPasteboardTypePDF, NSPasteboardTypePNG) };
    let ok = board.setData_forType(Some(&NSData::with_bytes(pdf)), as_pdf)
        && board.setData_forType(Some(&NSData::with_bytes(png)), as_png);
    if ok { Ok(()) } else { Err("the clipboard refused the figure".into()) }
}

#[cfg(not(target_os = "macos"))]
fn write_figure(_pdf: &[u8], _png: &[u8]) -> Result<(), String> {
    Err("not available here".into())
}

/// The text on the clipboard, for pasting. In the Mac web view, reading it from the page makes the user
/// click a "Paste" button first; other systems use the browser's own clipboard instead.
#[tauri::command]
fn clipboard_text() -> String {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
        // SAFETY: a constant string that AppKit exports
        let text = NSPasteboard::generalPasteboard().stringForType(unsafe { NSPasteboardTypeString });
        text.map(|t| t.to_string()).unwrap_or_default()
    }
    #[cfg(not(target_os = "macos"))]
    String::new()
}

/// The picture on the clipboard (PNG, or TIFF as many Mac apps copy), or nothing. Read here for the
/// same reason as the text.
#[tauri::command]
fn clipboard_picture() -> tauri::ipc::Response {
    tauri::ipc::Response::new(read_picture())
}

#[cfg(target_os = "macos")]
fn read_picture() -> Vec<u8> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeTIFF};
    let board = NSPasteboard::generalPasteboard();
    // SAFETY: both are constant strings that AppKit exports
    let (png, tiff) = unsafe { (NSPasteboardTypePNG, NSPasteboardTypeTIFF) };
    board.dataForType(png).or_else(|| board.dataForType(tiff)).map(|d| d.to_vec()).unwrap_or_default()
}

#[cfg(not(target_os = "macos"))]
fn read_picture() -> Vec<u8> {
    Vec::new()
}

/// Files named on the command line. Windows and Linux start the app this way when a file is
/// double-clicked; macOS sends an `Opened` event instead (see `run`).
#[cfg(not(any(target_os = "macos", target_os = "ios")))]
fn files_from_args(args: impl Iterator<Item = std::ffi::OsString>, start_dir: &std::path::Path) -> Vec<String> {
    args.filter_map(|a| {
        // some file managers pass file:// addresses rather than paths
        let path = match a.to_str().filter(|s| s.starts_with("file://")) {
            Some(url) => tauri::Url::parse(url).ok()?.to_file_path().ok()?,
            None => a.into(),
        };
        let path = std::path::absolute(start_dir.join(path)).ok()?;
        path.is_file().then(|| path.to_string_lossy().into_owned())
    })
    .collect()
}

/// The folder the app was started from, which relative file names refer to. An AppImage moves into
/// its own folder before the app starts; OWD or PWD then still holds the original one.
#[cfg(not(any(target_os = "macos", target_os = "ios")))]
fn start_dir() -> std::path::PathBuf {
    let original = std::env::var_os("APPDIR").and_then(|_| std::env::var_os("OWD").or_else(|| std::env::var_os("PWD")));
    original.map(Into::into).or_else(|| std::env::current_dir().ok()).unwrap_or_default()
}

/// WebKitGTK's fast drawing path shows an empty window with NVIDIA's own Linux driver, so turn it
/// off there. Setting WEBKIT_DISABLE_DMABUF_RENDERER yourself (0 or 1) wins.
#[cfg(target_os = "linux")]
fn work_around_nvidia() {
    const VAR: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
    if std::env::var_os(VAR).is_none() && std::path::Path::new("/proc/driver/nvidia/version").exists() {
        std::env::set_var(VAR, "1");
    }
}

pub fn run() {
    #[cfg(target_os = "linux")]
    work_around_nvidia();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(PendingFiles::default())
        .manage(QuitAllowed::default())
        .setup(|_app| {
            #[cfg(not(any(target_os = "macos", target_os = "ios")))]
            {
                use tauri_plugin_fs::FsExt;
                let paths = files_from_args(std::env::args_os().skip(1), &start_dir());
                for p in &paths {
                    let _ = _app.fs_scope().allow_file(p);
                }
                _app.state::<PendingFiles>().0.lock().unwrap().extend(paths);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![take_pending_files, quit_now, copy_figure, clipboard_text, clipboard_picture])
        .build(tauri::generate_context!())
        .expect("error while building mechdraw")
        .run(|_app, _event| {
            // Cmd+Q, the Quit menu item or the window's close button: let the page ask
            // "Save changes?" first; it calls quit_now when it is fine to go
            let allowed = || _app.state::<QuitAllowed>().0.load(Ordering::SeqCst);
            match &_event {
                tauri::RunEvent::ExitRequested { code: None, api, .. } if !allowed() => {
                    api.prevent_exit();
                    let _ = _app.emit("quit-requested", ());
                }
                tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::CloseRequested { api, .. }, .. } if !allowed() => {
                    api.prevent_close();
                    let _ = _app.emit("quit-requested", ());
                }
                _ => {}
            }
            // Double-clicking a .mechdraw or .cdxml file in Finder (macOS)
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = &_event {
                let paths: Vec<String> = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                // allow the page to read these files, then hand them over
                {
                    use tauri_plugin_fs::FsExt;
                    for p in &paths {
                        let _ = _app.fs_scope().allow_file(p);
                    }
                }
                _app.state::<PendingFiles>().0.lock().unwrap().extend(paths.clone());
                let _ = _app.emit("open-files", paths);
            }
        });
}

#[cfg(all(test, not(any(target_os = "macos", target_os = "ios"))))]
mod tests {
    use super::files_from_args;

    #[test]
    fn keeps_only_existing_files() {
        let file = std::env::temp_dir().join("mechdraw args test.mechdraw");
        std::fs::write(&file, "{}").unwrap();
        let url = tauri::Url::from_file_path(&file).unwrap().to_string();
        let relative = file.file_name().unwrap().to_owned();
        let args = ["--flag".into(), "no-such-file.mechdraw".into(), file.clone().into_os_string(), relative, url.into()];
        let path = file.to_string_lossy().into_owned();
        assert_eq!(files_from_args(args.into_iter(), &std::env::temp_dir()), vec![path.clone(), path.clone(), path]);
        std::fs::remove_file(file).unwrap();
    }
}

#[cfg(all(test, target_os = "macos"))]
mod mac_tests {
    #[test]
    fn figure_reaches_the_clipboard() {
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypePDF, NSPasteboardTypePNG, NSPasteboardTypeString};
        super::write_figure(b"%PDF-1.3 test", b"png test").unwrap();
        let board = NSPasteboard::generalPasteboard();
        let read = |t| board.dataForType(t).map(|d| d.to_vec());
        assert_eq!(read(unsafe { NSPasteboardTypePDF }).unwrap(), b"%PDF-1.3 test");
        assert_eq!(read(unsafe { NSPasteboardTypePNG }).unwrap(), b"png test");
        // a figure holds no text; text from another app comes back as it is
        assert_eq!(super::clipboard_text(), "");
        assert_eq!(super::read_picture(), b"png test");
        board.clearContents();
        board.setString_forType(&objc2_foundation::NSString::from_str("CC(=O)O é"), unsafe { NSPasteboardTypeString });
        assert_eq!(super::clipboard_text(), "CC(=O)O é");
    }
}
