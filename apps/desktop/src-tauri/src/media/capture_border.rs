use std::sync::{Arc, atomic::AtomicBool};

use crate::media::wgc_capture::WgcTarget;

#[cfg(not(target_os = "windows"))]
pub fn spawn_capture_border(_target: WgcTarget, _stop: Arc<AtomicBool>) {}

#[cfg(target_os = "windows")]
pub fn spawn_capture_border(target: WgcTarget, stop: Arc<AtomicBool>) {
    win_border::spawn_capture_border_impl(target, stop);
}

#[cfg(target_os = "windows")]
mod win_border {
    use std::sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    };
    use std::time::Duration;

    use windows::Win32::{
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM},
        Graphics::Gdi::{
            BeginPaint, CreateSolidBrush, DeleteObject, EndPaint, FillRect, GetMonitorInfoW,
            HMONITOR, InvalidateRect, MONITORINFO, PAINTSTRUCT,
        },
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{
            CS_HREDRAW, CS_VREDRAW, CreateWindowExW, DefWindowProcW, DestroyWindow,
            DispatchMessageW, GetWindowRect, HWND_TOPMOST, IsIconic, IsWindow, IsWindowVisible,
            LWA_ALPHA, LWA_COLORKEY, MSG, PM_REMOVE, PeekMessageW, RegisterClassW, SW_HIDE,
            SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_SHOWWINDOW, SetLayeredWindowAttributes,
            SetWindowDisplayAffinity, SetWindowPos, ShowWindow, TranslateMessage,
            WDA_EXCLUDEFROMCAPTURE, WM_ERASEBKGND, WM_PAINT, WNDCLASSW, WS_EX_LAYERED,
            WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
        },
    };
    use windows_core::w;

    use crate::media::wgc_capture::WgcTarget;

    // Magenta chroma key (BGR: 0x00FF00FF) for transparent interior
    const CHROMA_KEY_BGR: u32 = 0x00FF_00FF;
    // Vox accent indigo (#585BE8 -> RGB(88, 91, 232) -> BGR 0x00E85B58)
    const VOX_BORDER_BGR: u32 = 0x00E8_5B58;
    const BORDER_THICKNESS: i32 = 2;

    unsafe extern "system" fn border_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_ERASEBKGND => LRESULT(1),
            WM_PAINT => {
                let mut ps = PAINTSTRUCT::default();
                let hdc = unsafe { BeginPaint(hwnd, &mut ps) };
                if !hdc.is_invalid() {
                    let mut rc = RECT::default();
                    let _ = unsafe {
                        windows::Win32::UI::WindowsAndMessaging::GetClientRect(hwnd, &mut rc)
                    };
                    unsafe {
                        let key_brush = CreateSolidBrush(COLORREF(CHROMA_KEY_BGR));
                        let _ = FillRect(hdc, &rc, key_brush);
                        let _ = DeleteObject(key_brush.into());

                        let border_brush = CreateSolidBrush(COLORREF(VOX_BORDER_BGR));
                        let top = RECT {
                            left: rc.left,
                            top: rc.top,
                            right: rc.right,
                            bottom: (rc.top + BORDER_THICKNESS).min(rc.bottom),
                        };
                        let bottom = RECT {
                            left: rc.left,
                            top: (rc.bottom - BORDER_THICKNESS).max(rc.top),
                            right: rc.right,
                            bottom: rc.bottom,
                        };
                        let left = RECT {
                            left: rc.left,
                            top: rc.top,
                            right: (rc.left + BORDER_THICKNESS).min(rc.right),
                            bottom: rc.bottom,
                        };
                        let right = RECT {
                            left: (rc.right - BORDER_THICKNESS).max(rc.left),
                            top: rc.top,
                            right: rc.right,
                            bottom: rc.bottom,
                        };
                        let _ = FillRect(hdc, &top, border_brush);
                        let _ = FillRect(hdc, &bottom, border_brush);
                        let _ = FillRect(hdc, &left, border_brush);
                        let _ = FillRect(hdc, &right, border_brush);
                        let _ = DeleteObject(border_brush.into());
                        let _ = EndPaint(hwnd, &ps);
                    }
                }
                LRESULT(0)
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    fn query_target_rect(target: WgcTarget) -> Option<RECT> {
        match target {
            WgcTarget::Monitor(raw) => {
                let hmon = HMONITOR(raw as *mut core::ffi::c_void);
                let mut info = MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                if unsafe { GetMonitorInfoW(hmon, &mut info) }.as_bool() {
                    Some(info.rcMonitor)
                } else {
                    None
                }
            }
            WgcTarget::Window(raw) => {
                let hwnd = HWND(raw as *mut core::ffi::c_void);
                unsafe {
                    if !IsWindow(Some(hwnd)).as_bool()
                        || !IsWindowVisible(hwnd).as_bool()
                        || IsIconic(hwnd).as_bool()
                    {
                        return None;
                    }
                    let mut rect = RECT::default();
                    if GetWindowRect(hwnd, &mut rect).is_ok()
                        && rect.right > rect.left
                        && rect.bottom > rect.top
                    {
                        Some(rect)
                    } else {
                        None
                    }
                }
            }
        }
    }

    pub fn spawn_capture_border_impl(target: WgcTarget, stop: Arc<AtomicBool>) {
        let _ = std::thread::Builder::new()
            .name(String::from("vox-capture-border"))
            .spawn(move || {
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let hinstance = unsafe { GetModuleHandleW(None) }.unwrap_or_default();
                    let class_name = w!("VoxCaptureBorderOverlay");
                    let wc = WNDCLASSW {
                        style: CS_HREDRAW | CS_VREDRAW,
                        lpfnWndProc: Some(border_wnd_proc),
                        hInstance: hinstance.into(),
                        lpszClassName: class_name,
                        ..Default::default()
                    };
                    unsafe {
                        let _ = RegisterClassW(&wc);
                    }

                    let ex_style = WS_EX_LAYERED
                        | WS_EX_TRANSPARENT
                        | WS_EX_TOPMOST
                        | WS_EX_TOOLWINDOW
                        | WS_EX_NOACTIVATE;

                    let Ok(overlay) = (unsafe {
                        CreateWindowExW(
                            ex_style,
                            class_name,
                            w!(""),
                            WS_POPUP,
                            0,
                            0,
                            0,
                            0,
                            None,
                            None,
                            Some(hinstance.into()),
                            None,
                        )
                    }) else {
                        return;
                    };

                    unsafe {
                        let _ = SetLayeredWindowAttributes(
                            overlay,
                            COLORREF(CHROMA_KEY_BGR),
                            185,
                            LWA_COLORKEY | LWA_ALPHA,
                        );
                        let _ = SetWindowDisplayAffinity(overlay, WDA_EXCLUDEFROMCAPTURE);
                    }

                    let mut last_rect: Option<RECT> = None;
                    let mut visible = false;

                    while !stop.load(Ordering::Relaxed) {
                        let mut msg = MSG::default();
                        while unsafe { PeekMessageW(&mut msg, Some(overlay), 0, 0, PM_REMOVE) }
                            .as_bool()
                        {
                            unsafe {
                                let _ = TranslateMessage(&msg);
                                DispatchMessageW(&msg);
                            }
                        }

                        match query_target_rect(target) {
                            Some(rc) => {
                                let changed = last_rect.is_none_or(|prev| {
                                    prev.left != rc.left
                                        || prev.top != rc.top
                                        || prev.right != rc.right
                                        || prev.bottom != rc.bottom
                                });
                                if changed || !visible {
                                    let w = (rc.right - rc.left).max(4);
                                    let h = (rc.bottom - rc.top).max(4);
                                    unsafe {
                                        let _ = SetWindowPos(
                                            overlay,
                                            Some(HWND_TOPMOST),
                                            rc.left,
                                            rc.top,
                                            w,
                                            h,
                                            SWP_NOACTIVATE | SWP_SHOWWINDOW,
                                        );
                                        if !visible {
                                            let _ = ShowWindow(overlay, SW_SHOWNOACTIVATE);
                                        }
                                        let _ = InvalidateRect(Some(overlay), None, false);
                                    }
                                    last_rect = Some(rc);
                                    visible = true;
                                }
                            }
                            None => {
                                if visible {
                                    unsafe {
                                        let _ = ShowWindow(overlay, SW_HIDE);
                                    }
                                    visible = false;
                                }
                                if let WgcTarget::Window(raw) = target {
                                    let hwnd = HWND(raw as *mut core::ffi::c_void);
                                    if !unsafe { IsWindow(Some(hwnd)).as_bool() } {
                                        break;
                                    }
                                }
                            }
                        }

                        std::thread::sleep(Duration::from_millis(60));
                    }

                    unsafe {
                        let _ = DestroyWindow(overlay);
                    }
                }));
            });
    }
}
