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
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM},
        Graphics::{
            Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute},
            Gdi::{
                AC_SRC_ALPHA, AC_SRC_OVER, BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BLENDFUNCTION,
                CreateCompatibleDC, CreateDIBSection, DIB_RGB_COLORS, DeleteDC, DeleteObject,
                GetDC, GetMonitorInfoW, HBITMAP, HDC, HMONITOR, MONITORINFO, ReleaseDC,
                SelectObject,
            },
        },
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetWindowRect,
            HWND_TOPMOST, IsIconic, IsWindow, IsWindowVisible, MSG, PM_REMOVE, PeekMessageW,
            RegisterClassW, SW_HIDE, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_SHOWWINDOW,
            SetWindowDisplayAffinity, SetWindowPos, ShowWindow, TranslateMessage, ULW_ALPHA,
            UpdateLayeredWindow, WDA_EXCLUDEFROMCAPTURE, WNDCLASSW, WS_EX_LAYERED,
            WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
        },
    };
    use windows_core::w;

    use crate::media::wgc_capture::WgcTarget;

    // Outward/inward padding around the visible frame edge for soft glow & yellow-border coverage.
    const PAD: i32 = 3;
    // Vekko accent indigo (#6366F1 -> R=99, G=102, B=241)
    const VOX_R: f32 = 99.0;
    const VOX_G: f32 = 102.0;
    const VOX_B: f32 = 241.0;

    unsafe extern "system" fn border_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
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
                    let dwm_ok = DwmGetWindowAttribute(
                        hwnd,
                        DWMWA_EXTENDED_FRAME_BOUNDS,
                        (&mut rect as *mut RECT).cast(),
                        std::mem::size_of::<RECT>() as u32,
                    )
                    .is_ok();
                    if (!dwm_ok && GetWindowRect(hwnd, &mut rect).is_err())
                        || rect.right <= rect.left
                        || rect.bottom <= rect.top
                    {
                        return None;
                    }
                    Some(rect)
                }
            }
        }
    }

    struct DibSurface {
        hdc: HDC,
        bitmap: HBITMAP,
        bits: *mut u32,
        w: i32,
        h: i32,
    }

    impl DibSurface {
        fn new(screen_dc: HDC, w: i32, h: i32) -> Option<Self> {
            let mem_dc = unsafe { CreateCompatibleDC(Some(screen_dc)) };
            if mem_dc.is_invalid() {
                return None;
            }
            let bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // top-down DIB
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
            let bitmap = unsafe {
                CreateDIBSection(Some(mem_dc), &bmi, DIB_RGB_COLORS, &mut bits_ptr, None, 0)
            };
            let Ok(bitmap) = bitmap else {
                unsafe {
                    let _ = DeleteDC(mem_dc);
                }
                return None;
            };
            if bits_ptr.is_null() {
                unsafe {
                    let _ = DeleteObject(bitmap.into());
                    let _ = DeleteDC(mem_dc);
                }
                return None;
            }
            unsafe {
                let _ = SelectObject(mem_dc, bitmap.into());
            }
            Some(Self {
                hdc: mem_dc,
                bitmap,
                bits: bits_ptr.cast::<u32>(),
                w,
                h,
            })
        }

        fn paint_smooth_border(&self) {
            let w = self.w;
            let h = self.h;
            if w <= 0 || h <= 0 {
                return;
            }
            let pixels = unsafe { std::slice::from_raw_parts_mut(self.bits, (w * h) as usize) };
            pixels.fill(0);

            // Paint only the outer perimeter band (thickness = PAD + 3) so interior stays 0x00000000
            // and UpdateLayeredWindow stays O(perimeter) instead of O(area) on 4K monitors.
            let band = (PAD + 3).min(w / 2).min(h / 2);
            let corner_r = 7.0f32;
            let ring_center = (PAD as f32) - 0.25;
            let ring_half = 2.15f32;

            let paint_pixel = |px: i32, py: i32, buf: &mut [u32]| {
                // Distance to nearest rounded-rectangle edge:
                let dx_edge = (px as f32).min((w - 1 - px) as f32);
                let dy_edge = (py as f32).min((h - 1 - py) as f32);

                let dist_from_outer = if dx_edge < corner_r && dy_edge < corner_r {
                    let cx = corner_r - dx_edge;
                    let cy = corner_r - dy_edge;
                    corner_r - (cx * cx + cy * cy).sqrt()
                } else {
                    dx_edge.min(dy_edge)
                };

                if dist_from_outer < 0.0 {
                    return;
                }
                let d = (dist_from_outer - ring_center).abs();
                if d >= ring_half {
                    return;
                }
                // Smooth cosine falloff: strong core right over the frame edge, feathered glow edges
                let t = 1.0 - (d / ring_half);
                let alpha_f = (t * t * (3.0 - 2.0 * t)) * 0.88;
                let a = (alpha_f * 255.0).round().clamp(0.0, 255.0) as u32;
                if a == 0 {
                    return;
                }
                let r = ((VOX_R * alpha_f).round() as u32).min(a);
                let g = ((VOX_G * alpha_f).round() as u32).min(a);
                let b = ((VOX_B * alpha_f).round() as u32).min(a);
                buf[(py * w + px) as usize] = (a << 24) | (r << 16) | (g << 8) | b;
            };

            // Top & bottom bands
            for y in 0..band {
                for x in 0..w {
                    paint_pixel(x, y, pixels);
                }
            }
            for y in (h - band).max(band)..h {
                for x in 0..w {
                    paint_pixel(x, y, pixels);
                }
            }
            // Left & right bands (excluding top/bottom already painted)
            for y in band..(h - band).max(band) {
                for x in 0..band {
                    paint_pixel(x, y, pixels);
                }
                for x in (w - band).max(band)..w {
                    paint_pixel(x, y, pixels);
                }
            }
        }
    }

    impl Drop for DibSurface {
        fn drop(&mut self) {
            unsafe {
                let _ = DeleteObject(self.bitmap.into());
                let _ = DeleteDC(self.hdc);
            }
        }
    }

    pub fn spawn_capture_border_impl(target: WgcTarget, stop: Arc<AtomicBool>) {
        let _ = std::thread::Builder::new()
            .name(String::from("vekko-capture-border"))
            .spawn(move || {
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let hinstance = unsafe { GetModuleHandleW(None) }.unwrap_or_default();
                    let class_name = w!("VekkoCaptureBorderOverlay");
                    let wc = WNDCLASSW {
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
                        let _ = SetWindowDisplayAffinity(overlay, WDA_EXCLUDEFROMCAPTURE);
                    }

                    let screen_dc = unsafe { GetDC(None) };
                    let mut surface: Option<DibSurface> = None;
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
                                let ov_left = rc.left - PAD;
                                let ov_top = rc.top - PAD;
                                let ov_w = ((rc.right - rc.left) + PAD * 2).max(16);
                                let ov_h = ((rc.bottom - rc.top) + PAD * 2).max(16);
                                let ov_rc = RECT {
                                    left: ov_left,
                                    top: ov_top,
                                    right: ov_left + ov_w,
                                    bottom: ov_top + ov_h,
                                };

                                let changed = last_rect.is_none_or(|prev| {
                                    prev.left != ov_rc.left
                                        || prev.top != ov_rc.top
                                        || prev.right != ov_rc.right
                                        || prev.bottom != ov_rc.bottom
                                });
                                if changed || !visible {
                                    let size_changed =
                                        surface.as_ref().is_none_or(|s| s.w != ov_w || s.h != ov_h);
                                    if size_changed && !screen_dc.is_invalid() {
                                        surface = DibSurface::new(screen_dc, ov_w, ov_h);
                                        if let Some(ref s) = surface {
                                            s.paint_smooth_border();
                                        }
                                    }

                                    if let Some(ref s) = surface {
                                        let dst_pt = POINT {
                                            x: ov_rc.left,
                                            y: ov_rc.top,
                                        };
                                        let src_pt = POINT { x: 0, y: 0 };
                                        let sz = SIZE { cx: ov_w, cy: ov_h };
                                        let blend = BLENDFUNCTION {
                                            BlendOp: AC_SRC_OVER as u8,
                                            BlendFlags: 0,
                                            SourceConstantAlpha: 255,
                                            AlphaFormat: AC_SRC_ALPHA as u8,
                                        };
                                        unsafe {
                                            let _ = UpdateLayeredWindow(
                                                overlay,
                                                Some(screen_dc),
                                                Some(&dst_pt),
                                                Some(&sz),
                                                Some(s.hdc),
                                                Some(&src_pt),
                                                COLORREF(0),
                                                Some(&blend),
                                                ULW_ALPHA,
                                            );
                                            let _ = SetWindowPos(
                                                overlay,
                                                Some(HWND_TOPMOST),
                                                ov_rc.left,
                                                ov_rc.top,
                                                ov_w,
                                                ov_h,
                                                SWP_NOACTIVATE | SWP_SHOWWINDOW,
                                            );
                                            if !visible {
                                                let _ = ShowWindow(overlay, SW_SHOWNOACTIVATE);
                                            }
                                        }
                                    }
                                    last_rect = Some(ov_rc);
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

                        std::thread::sleep(Duration::from_millis(45));
                    }

                    drop(surface);
                    if !screen_dc.is_invalid() {
                        unsafe {
                            ReleaseDC(None, screen_dc);
                        }
                    }
                    unsafe {
                        let _ = DestroyWindow(overlay);
                    }
                }));
            });
    }
}
