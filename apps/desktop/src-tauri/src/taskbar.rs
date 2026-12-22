use serde::Deserialize;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
pub struct TaskbarCallControls {
    pub in_call: bool,
    pub muted: bool,
    pub deafened: bool,
    pub camera_on: bool,
}

#[cfg(target_os = "windows")]
mod imp {
    use std::cell::RefCell;

    use tauri::{AppHandle, Emitter, Manager};
    use windows::{
        Win32::{
            Foundation::{HWND, LPARAM, LRESULT, RPC_E_CHANGED_MODE, WPARAM},
            Graphics::Gdi::{
                BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateBitmap, CreateDIBSection,
                DIB_RGB_COLORS, DeleteObject, HBITMAP, HDC,
            },
            System::Com::{
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            },
            UI::{
                Shell::{
                    DefSubclassProc, ITaskbarList3, SetWindowSubclass, THB_FLAGS, THB_ICON,
                    THB_TOOLTIP, THBF_ENABLED, THBF_HIDDEN, THBN_CLICKED, THUMBBUTTON, TaskbarList,
                },
                WindowsAndMessaging::{
                    ChangeWindowMessageFilterEx, CreateIconIndirect, DestroyIcon, HICON, ICONINFO,
                    MSGFLT_ALLOW, RegisterWindowMessageW, WM_COMMAND,
                },
            },
        },
        core::{BOOL, w},
    };

    use super::TaskbarCallControls;
    use crate::tray::HotkeyActionEvent;

    const BTN_CAMERA: u32 = 1;
    const BTN_MUTE: u32 = 2;
    const BTN_DEAFEN: u32 = 3;
    const BTN_DISCONNECT: u32 = 4;
    const SUBCLASS_ID: usize = 0x564F_5831;

    thread_local! {
        static CONTROLLER: RefCell<Option<TaskbarController>> = const { RefCell::new(None) };
    }

    struct TaskbarController {
        app: AppHandle,
        hwnd: HWND,
        taskbar: ITaskbarList3,
        taskbar_created_msg: u32,
        buttons_added: bool,
        controls: TaskbarCallControls,
        icons: TaskbarIcons,
    }

    struct TaskbarIcons {
        camera_off: HICON,
        camera_on: HICON,
        mic_on: HICON,
        mic_muted: HICON,
        headset_on: HICON,
        headset_deafened: HICON,
        disconnect: HICON,
    }

    impl Drop for TaskbarIcons {
        fn drop(&mut self) {
            unsafe {
                for icon in [
                    self.camera_off,
                    self.camera_on,
                    self.mic_on,
                    self.mic_muted,
                    self.headset_on,
                    self.headset_deafened,
                    self.disconnect,
                ] {
                    if !icon.0.is_null() {
                        let _ = DestroyIcon(icon);
                    }
                }
            }
        }
    }

    impl TaskbarIcons {
        fn create() -> Result<Self, String> {
            Ok(Self {
                camera_off: create_hicon(&super::icons::render_camera_icon(false))?,
                camera_on: create_hicon(&super::icons::render_camera_icon(true))?,
                mic_on: create_hicon(&super::icons::render_mic_icon(false))?,
                mic_muted: create_hicon(&super::icons::render_mic_icon(true))?,
                headset_on: create_hicon(&super::icons::render_headset_icon(false))?,
                headset_deafened: create_hicon(&super::icons::render_headset_icon(true))?,
                disconnect: create_hicon(&super::icons::render_disconnect_icon())?,
            })
        }
    }

    impl TaskbarController {
        fn build_buttons(&self) -> [THUMBBUTTON; 4] {
            let c = self.controls;
            let mask = THB_ICON | THB_TOOLTIP | THB_FLAGS;
            let call_flag = if c.in_call { THBF_ENABLED } else { THBF_HIDDEN };

            [
                THUMBBUTTON {
                    dwMask: mask,
                    iId: BTN_CAMERA,
                    hIcon: if c.camera_on {
                        self.icons.camera_on
                    } else {
                        self.icons.camera_off
                    },
                    szTip: super::icons::encode_tip(if c.camera_on {
                        "Turn Off Camera"
                    } else {
                        "Turn On Camera"
                    }),
                    dwFlags: call_flag,
                    ..Default::default()
                },
                THUMBBUTTON {
                    dwMask: mask,
                    iId: BTN_MUTE,
                    hIcon: if c.muted {
                        self.icons.mic_muted
                    } else {
                        self.icons.mic_on
                    },
                    szTip: super::icons::encode_tip(if c.muted { "Unmute" } else { "Mute" }),
                    dwFlags: THBF_ENABLED,
                    ..Default::default()
                },
                THUMBBUTTON {
                    dwMask: mask,
                    iId: BTN_DEAFEN,
                    hIcon: if c.deafened {
                        self.icons.headset_deafened
                    } else {
                        self.icons.headset_on
                    },
                    szTip: super::icons::encode_tip(if c.deafened { "Undeafen" } else { "Deafen" }),
                    dwFlags: THBF_ENABLED,
                    ..Default::default()
                },
                THUMBBUTTON {
                    dwMask: mask,
                    iId: BTN_DISCONNECT,
                    hIcon: self.icons.disconnect,
                    szTip: super::icons::encode_tip("Disconnect"),
                    dwFlags: call_flag,
                    ..Default::default()
                },
            ]
        }

        fn apply_buttons(&mut self) {
            let buttons = self.build_buttons();
            unsafe {
                if !self.buttons_added {
                    if self.taskbar.ThumbBarAddButtons(self.hwnd, &buttons).is_ok() {
                        self.buttons_added = true;
                    }
                } else if let Err(err) = self.taskbar.ThumbBarUpdateButtons(self.hwnd, &buttons) {
                    tracing::debug!(?err, "ThumbBarUpdateButtons failed");
                }
            }
        }
    }

    fn create_hicon(bgra: &[u8; 32 * 32 * 4]) -> Result<HICON, String> {
        let mut bmi = BITMAPINFO::default();
        bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = 32;
        bmi.bmiHeader.biHeight = -32;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB.0;

        unsafe {
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let hbm_color: HBITMAP = CreateDIBSection(
                Some(HDC::default()),
                &bmi,
                DIB_RGB_COLORS,
                &mut bits,
                None,
                0,
            )
            .map_err(|e| format!("CreateDIBSection failed: {e}"))?;

            if bits.is_null() {
                let _ = DeleteObject(hbm_color.into());
                return Err(String::from("CreateDIBSection returned null pixel buffer"));
            }

            std::ptr::copy_nonoverlapping(bgra.as_ptr(), bits.cast::<u8>(), bgra.len());

            let hbm_mask: HBITMAP = CreateBitmap(32, 32, 1, 1, None);
            let icon_info = ICONINFO {
                fIcon: BOOL(1),
                xHotspot: 0,
                yHotspot: 0,
                hbmMask: hbm_mask,
                hbmColor: hbm_color,
            };

            let icon = CreateIconIndirect(&icon_info);
            let _ = DeleteObject(hbm_color.into());
            if !hbm_mask.0.is_null() {
                let _ = DeleteObject(hbm_mask.into());
            }
            icon.map_err(|e| format!("CreateIconIndirect failed: {e}"))
        }
    }

    unsafe extern "system" fn subclass_proc(
        hwnd: HWND,
        umsg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid_subclass: usize,
        _dw_ref_data: usize,
    ) -> LRESULT {
        if handle_taskbar_message(umsg, wparam) {
            LRESULT(0)
        } else {
            unsafe { DefSubclassProc(hwnd, umsg, wparam, lparam) }
        }
    }

    fn handle_taskbar_message(umsg: u32, wparam: WPARAM) -> bool {
        CONTROLLER
            .try_with(|cell| {
                // Shell COM calls can re-enter the window procedure while buttons are updating.
                let Ok(mut borrow) = cell.try_borrow_mut() else {
                    return false;
                };
                let Some(ctrl) = borrow.as_mut() else {
                    return false;
                };

                if ctrl.taskbar_created_msg != 0 && umsg == ctrl.taskbar_created_msg {
                    ctrl.buttons_added = false;
                    ctrl.apply_buttons();
                    return false;
                }

                if umsg == WM_COMMAND {
                    let notify_code = ((wparam.0 >> 16) & 0xffff) as u32;
                    if notify_code == THBN_CLICKED {
                        let button_id = (wparam.0 & 0xffff) as u32;
                        let action = match button_id {
                            BTN_CAMERA => Some("toggle_camera"),
                            BTN_MUTE => Some("toggle_mute"),
                            BTN_DEAFEN => Some("toggle_deafen"),
                            BTN_DISCONNECT => Some("disconnect_call"),
                            _ => None,
                        };
                        if let Some(action) = action {
                            let _ = ctrl.app.emit(
                                "vox://hotkey-action",
                                HotkeyActionEvent {
                                    action: String::from(action),
                                },
                            );
                            return true;
                        }
                    }
                }
                false
            })
            .unwrap_or(false)
    }

    #[test]
    fn nested_window_message_falls_through_during_toolbar_update() {
        CONTROLLER.with(|cell| {
            let _updating = cell.borrow_mut();
            assert!(!handle_taskbar_message(WM_COMMAND, WPARAM(0)));
        });
    }

    pub fn init_taskbar(app: &AppHandle) {
        let app_handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(window) = app_handle.get_webview_window("main") else {
                return;
            };
            let Ok(hwnd) = window.hwnd() else {
                return;
            };

            unsafe {
                let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
                if hr.is_err() && hr != RPC_E_CHANGED_MODE {
                    tracing::warn!(?hr, "CoInitializeEx failed for taskbar toolbar");
                    return;
                }

                let taskbar: ITaskbarList3 =
                    match CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER) {
                        Ok(tb) => tb,
                        Err(err) => {
                            tracing::warn!(?err, "CoCreateInstance(TaskbarList) failed");
                            return;
                        }
                    };

                if let Err(err) = taskbar.HrInit() {
                    tracing::warn!(?err, "ITaskbarList3::HrInit failed");
                    return;
                }

                let taskbar_created_msg = RegisterWindowMessageW(w!("TaskbarButtonCreated"));
                if taskbar_created_msg != 0 {
                    let _ =
                        ChangeWindowMessageFilterEx(hwnd, taskbar_created_msg, MSGFLT_ALLOW, None);
                }

                let icons = match TaskbarIcons::create() {
                    Ok(icons) => icons,
                    Err(err) => {
                        tracing::warn!(%err, "failed building taskbar toolbar icons");
                        return;
                    }
                };

                let mut controller = TaskbarController {
                    app: app_handle.clone(),
                    hwnd,
                    taskbar,
                    taskbar_created_msg,
                    buttons_added: false,
                    controls: TaskbarCallControls::default(),
                    icons,
                };

                if !SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0).as_bool() {
                    tracing::warn!("SetWindowSubclass failed for taskbar toolbar");
                    return;
                }

                controller.apply_buttons();
                CONTROLLER.with(|cell| {
                    *cell.borrow_mut() = Some(controller);
                });
            }
        });
    }

    pub fn update_taskbar_controls(app: &AppHandle, controls: TaskbarCallControls) {
        let _ = app.run_on_main_thread(move || {
            CONTROLLER.with(|cell| {
                let Ok(mut borrow) = cell.try_borrow_mut() else {
                    return;
                };
                if let Some(ctrl) = borrow.as_mut() {
                    ctrl.controls = controls;
                    ctrl.apply_buttons();
                }
            });
        });
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::TaskbarCallControls;

    pub fn init_taskbar(_app: &tauri::AppHandle) {}

    pub fn update_taskbar_controls(_app: &tauri::AppHandle, _controls: TaskbarCallControls) {}
}

pub use imp::{init_taskbar, update_taskbar_controls};

#[cfg(any(target_os = "windows", test))]
mod icons {
    pub const SIZE: usize = 32;
    const WHITE: (u8, u8, u8) = (232, 236, 242);
    const GREEN: (u8, u8, u8) = (34, 197, 94);
    const RED: (u8, u8, u8) = (239, 68, 68);
    const DISCONNECT_RED: (u8, u8, u8) = (248, 113, 113);

    pub fn encode_tip(text: &str) -> [u16; 260] {
        let mut buf = [0u16; 260];
        for (slot, unit) in buf[..259].iter_mut().zip(text.encode_utf16()) {
            *slot = unit;
        }
        buf
    }

    struct Canvas {
        bgra: [u8; SIZE * SIZE * 4],
    }

    impl Canvas {
        fn new() -> Self {
            Self {
                bgra: [0; SIZE * SIZE * 4],
            }
        }

        fn blend_pixel(&mut self, x: usize, y: usize, rgb: (u8, u8, u8), alpha: f32) {
            if alpha <= 0.0 || x >= SIZE || y >= SIZE {
                return;
            }
            let a = alpha.clamp(0.0, 1.0);
            let idx = (y * SIZE + x) * 4;
            let dst_a = f32::from(self.bgra[idx + 3]) / 255.0;
            let out_a = a + dst_a * (1.0 - a);
            if out_a <= 0.0 {
                return;
            }
            let blend = |src: u8, dst_p: u8| -> u8 {
                let s = f32::from(src) * a;
                let d = f32::from(dst_p) * (1.0 - a);
                (s + d).round().clamp(0.0, 255.0) as u8
            };
            // Premultiplied BGRA for 32-bpp CreateIconIndirect alpha icons
            self.bgra[idx] = blend(rgb.2, self.bgra[idx]);
            self.bgra[idx + 1] = blend(rgb.1, self.bgra[idx + 1]);
            self.bgra[idx + 2] = blend(rgb.0, self.bgra[idx + 2]);
            self.bgra[idx + 3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
        }

        fn fill(&mut self, rgb: (u8, u8, u8), sdf: impl Fn(f32, f32) -> f32) {
            for y in 0..SIZE {
                for x in 0..SIZE {
                    let dist = sdf(x as f32 + 0.5, y as f32 + 0.5);
                    let coverage = (0.75 - dist).clamp(0.0, 1.0);
                    if coverage > 0.0 {
                        self.blend_pixel(x, y, rgb, coverage);
                    }
                }
            }
        }
    }

    fn sd_round_box(px: f32, py: f32, cx: f32, cy: f32, hx: f32, hy: f32, r: f32) -> f32 {
        let qx = (px - cx).abs() - hx + r;
        let qy = (py - cy).abs() - hy + r;
        let out_x = qx.max(0.0);
        let out_y = qy.max(0.0);
        (out_x * out_x + out_y * out_y).sqrt() + qx.max(qy).min(0.0) - r
    }

    fn sd_segment(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
        let pax = px - ax;
        let pay = py - ay;
        let bax = bx - ax;
        let bay = by - ay;
        let denom = bax * bax + bay * bay;
        let h = if denom > 0.0 {
            ((pax * bax + pay * bay) / denom).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let dx = pax - bax * h;
        let dy = pay - bay * h;
        (dx * dx + dy * dy).sqrt()
    }

    fn sd_circle(px: f32, py: f32, cx: f32, cy: f32, r: f32) -> f32 {
        ((px - cx).powi(2) + (py - cy).powi(2)).sqrt() - r
    }

    fn sd_camera_wedge(px: f32, py: f32) -> f32 {
        // Right-pointing trapezoid lens cone x in [20.5, 27.0], y centered at 16
        let dx_left = 20.5 - px;
        let dx_right = px - 27.0;
        let t = ((px - 20.5) / 6.5).clamp(0.0, 1.0);
        let half_h = 2.6 + 3.2 * t;
        let dy = (py - 16.0).abs() - half_h;
        dx_left.max(dx_right).max(dy)
    }

    pub fn render_camera_icon(active: bool) -> [u8; SIZE * SIZE * 4] {
        let mut c = Canvas::new();
        let color = if active { GREEN } else { WHITE };
        c.fill(color, |x, y| {
            let body = sd_round_box(x, y, 12.5, 16.0, 7.2, 5.2, 2.0);
            let lens = sd_camera_wedge(x, y);
            body.min(lens)
        });
        c.bgra
    }

    pub fn render_mic_icon(muted: bool) -> [u8; SIZE * SIZE * 4] {
        let mut c = Canvas::new();
        let color = if muted { RED } else { WHITE };
        c.fill(color, |x, y| {
            let capsule = sd_round_box(x, y, 16.0, 11.5, 3.2, 5.5, 3.1);
            let arc_ring = (sd_circle(x, y, 16.0, 14.5, 6.2)).abs() - 1.1;
            let arc = if y >= 13.5 { arc_ring } else { 10.0 };
            let stem = sd_segment(x, y, 16.0, 20.7, 16.0, 25.0) - 1.1;
            let base = sd_segment(x, y, 11.5, 25.0, 20.5, 25.0) - 1.1;
            capsule.min(arc).min(stem).min(base)
        });
        if muted {
            c.fill(RED, |x, y| sd_segment(x, y, 6.5, 6.5, 25.5, 25.5) - 1.3);
        }
        c.bgra
    }

    pub fn render_headset_icon(deafened: bool) -> [u8; SIZE * SIZE * 4] {
        let mut c = Canvas::new();
        let color = if deafened { RED } else { WHITE };
        c.fill(color, |x, y| {
            let band_ring = sd_circle(x, y, 16.0, 15.5, 8.2).abs() - 1.25;
            let band = if y <= 17.5 { band_ring } else { 10.0 };
            let left_cup = sd_round_box(x, y, 8.3, 19.2, 2.2, 4.2, 1.6);
            let right_cup = sd_round_box(x, y, 23.7, 19.2, 2.2, 4.2, 1.6);
            band.min(left_cup).min(right_cup)
        });
        if deafened {
            c.fill(RED, |x, y| sd_segment(x, y, 6.5, 6.5, 25.5, 25.5) - 1.3);
        }
        c.bgra
    }

    pub fn render_disconnect_icon() -> [u8; SIZE * SIZE * 4] {
        let mut c = Canvas::new();
        c.fill(DISCONNECT_RED, |x, y| {
            // Downward curved handset + small x in upper right
            let arch = sd_circle(x, y, 15.0, 27.0, 10.5).abs() - 1.6;
            let handset = if (7.0..=23.0).contains(&x) && y <= 21.5 {
                arch
            } else {
                10.0
            };
            let left_ear = sd_round_box(x, y, 7.8, 20.2, 2.1, 2.0, 1.1);
            let right_ear = sd_round_box(x, y, 22.2, 20.2, 2.1, 2.0, 1.1);
            let x1 = sd_segment(x, y, 20.5, 7.5, 25.5, 12.5) - 1.0;
            let x2 = sd_segment(x, y, 25.5, 7.5, 20.5, 12.5) - 1.0;
            handset.min(left_ear).min(right_ear).min(x1).min(x2)
        });
        c.bgra
    }
}

#[cfg(test)]
mod tests {
    use super::icons::*;

    fn count_visible_pixels(buf: &[u8]) -> usize {
        buf.chunks_exact(4).filter(|px| px[3] > 32).count()
    }

    #[test]
    fn encode_tip_null_terminates_and_truncates() {
        let short = encode_tip("Mute");
        assert_eq!(short[0], b'M' as u16);
        assert_eq!(short[4], 0);

        let long_text = "x".repeat(300);
        let long = encode_tip(&long_text);
        assert_eq!(long[259], 0);
        assert_eq!(long[258], b'x' as u16);
    }

    #[test]
    fn renders_all_seven_taskbar_icons_with_expected_accents() {
        let cam_off = render_camera_icon(false);
        let cam_on = render_camera_icon(true);
        let mic_on = render_mic_icon(false);
        let mic_muted = render_mic_icon(true);
        let hs_on = render_headset_icon(false);
        let hs_deaf = render_headset_icon(true);
        let disc = render_disconnect_icon();

        for icon in [
            &cam_off, &cam_on, &mic_on, &mic_muted, &hs_on, &hs_deaf, &disc,
        ] {
            assert!(count_visible_pixels(icon) > 40);
        }

        // Active camera has green-dominant pixels (G > R, G > B)
        assert!(
            cam_on
                .chunks_exact(4)
                .any(|px| px[3] > 180 && px[1] > px[2] && px[1] > px[0])
        );
        // Muted mic and deafened headset have red-dominant pixels (R > G, R > B)
        for red_icon in [&mic_muted, &hs_deaf, &disc] {
            assert!(
                red_icon
                    .chunks_exact(4)
                    .any(|px| px[3] > 180 && px[2] > px[1] && px[2] > px[0])
            );
        }
    }
}
