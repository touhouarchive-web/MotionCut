//! Replays drawing calls recorded by `../record.mjs` on native Skia.
//!   mc-replay <recording.json> <output dir> raster|gl
#![allow(deprecated)]
use serde_json::Value;
use skia_safe::{
    canvas::SaveLayerRec, font_style, gpu, gradient_shader, image_filters, images, textlayout,
    wrapper::PointerWrapper, AlphaType, BlendMode, Canvas, ClipOp, Color, Color4f, ColorType, Data, FilterMode, FontMgr,
    FontStyle, Image, ImageFilter, ImageInfo, Matrix, MipmapMode, Paint, PaintCap, PaintJoin, PaintStyle, Path,
    Picture, PictureRecorder, Point, RRect, Rect, RuntimeEffect, SamplingOptions, Shader, Surface, TileMode,
};
use std::collections::HashMap;
use std::ffi::c_void;

extern "C" {
    fn mc_runtime_filter(
        effect: *mut c_void,
        uniforms: *const f32,
        vec4s: i32,
        radius: f32,
        inputs: *const *mut c_void,
        count: i32,
    ) -> *mut c_void;
}

fn f(v: &Value) -> f32 {
    v.as_f64().unwrap_or(0.0) as f32
}
fn floats(v: &Value) -> Vec<f32> {
    v.as_array().map(|a| a.iter().map(f).collect()).unwrap_or_default()
}
fn rect(v: &Value) -> Rect {
    let r = floats(v);
    Rect::from_xywh(r[0], r[1], r[2], r[3])
}
fn matrix(v: &Value) -> Matrix {
    let m = floats(v);
    if m.len() == 16 {
        return Matrix::new_all(m[0], m[1], m[3], m[4], m[5], m[7], m[12], m[13], m[15]);
    }
    Matrix::new_all(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8])
}
/// Bytes by truncation, as react-native-skia's native code does it.
fn color(v: &Value) -> Color {
    let c = floats(v);
    let b = |x: f32| (x * 255.0) as u8;
    Color::from_argb(b(c[3]), b(c[0]), b(c[1]), b(c[2]))
}
fn blend(v: &Value) -> BlendMode {
    const ALL: [BlendMode; 29] = [
        BlendMode::Clear, BlendMode::Src, BlendMode::Dst, BlendMode::SrcOver, BlendMode::DstOver, BlendMode::SrcIn,
        BlendMode::DstIn, BlendMode::SrcOut, BlendMode::DstOut, BlendMode::SrcATop, BlendMode::DstATop, BlendMode::Xor,
        BlendMode::Plus, BlendMode::Modulate, BlendMode::Screen, BlendMode::Overlay, BlendMode::Darken, BlendMode::Lighten,
        BlendMode::ColorDodge, BlendMode::ColorBurn, BlendMode::HardLight, BlendMode::SoftLight, BlendMode::Difference,
        BlendMode::Exclusion, BlendMode::Multiply, BlendMode::Hue, BlendMode::Saturation, BlendMode::Color,
        BlendMode::Luminosity,
    ];
    ALL[v.as_u64().unwrap() as usize]
}
fn tile(v: &Value) -> TileMode {
    [TileMode::Clamp, TileMode::Repeat, TileMode::Mirror, TileMode::Decal][v.as_u64().unwrap() as usize]
}
fn sampling(filter: &Value, mip: &Value) -> SamplingOptions {
    SamplingOptions::new(
        if filter.as_u64() == Some(1) { FilterMode::Linear } else { FilterMode::Nearest },
        [MipmapMode::None, MipmapMode::Nearest, MipmapMode::Linear][mip.as_u64().unwrap_or(0) as usize],
    )
}

#[derive(Default)]
struct Store {
    images: HashMap<u64, Image>,
    effects: HashMap<u64, RuntimeEffect>,
    shaders: HashMap<u64, Shader>,
    filters: HashMap<u64, ImageFilter>,
    pictures: HashMap<u64, Picture>,
    paragraphs: HashMap<u64, textlayout::Paragraph>,
    paths: HashMap<u64, Path>,
    fonts: Option<textlayout::FontCollection>,
}

impl Store {
    fn filter(&self, v: &Value) -> Option<ImageFilter> {
        v.as_u64().map(|id| self.filters[&id].clone())
    }

    fn paint(&self, v: &Value) -> Paint {
        let mut p = Paint::default();
        p.set_anti_alias(v["aa"].as_bool().unwrap_or(false));
        p.set_color(color(&v["color"]));
        if let Some(a) = v["alpha"].as_f64() {
            p.set_alpha_f(a as f32);
        }
        p.set_blend_mode(blend(&v["blend"]));
        if v["style"].as_u64() == Some(1) {
            p.set_style(PaintStyle::Stroke);
        }
        p.set_stroke_width(f(&v["width"]));
        p.set_stroke_cap([PaintCap::Butt, PaintCap::Round, PaintCap::Square][v["cap"].as_u64().unwrap_or(0) as usize]);
        p.set_stroke_join([PaintJoin::Miter, PaintJoin::Round, PaintJoin::Bevel][v["join"].as_u64().unwrap_or(0) as usize]);
        p.set_stroke_miter(f(&v["miter"]));
        if let Some(id) = v["shader"].as_u64() {
            p.set_shader(self.shaders[&id].clone());
        }
        p.set_image_filter(self.filter(&v["filter"]));
        if let Some(sigma) = v["blur"].as_f64() {
            p.set_mask_filter(skia_safe::MaskFilter::blur(skia_safe::BlurStyle::Normal, sigma as f32, true));
        }
        if v["luma"].as_bool() == Some(true) {
            p.set_color_filter(skia_safe::luma_color_filter::new());
        }
        p
    }

    fn text_style(&self, v: &Value) -> textlayout::TextStyle {
        let mut s = textlayout::TextStyle::new();
        let families: Vec<String> =
            v["fontFamilies"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        s.set_font_families(&families);
        s.set_font_size(f(&v["fontSize"]));
        s.set_font_style(font(&v["fontStyle"]));
        s.set_letter_spacing(f(&v["letterSpacing"]));
        s.set_height(f(&v["heightMultiplier"]));
        s.set_height_override(true);
        s.set_half_leading(v["halfLeading"].as_bool().unwrap_or(false));
        s.set_color(color(&v["color"]));
        s
    }

    fn define(&mut self, d: &Value) {
        let id = d["id"].as_u64().unwrap();
        match d["kind"].as_str().unwrap() {
            "effect" => {
                let e = RuntimeEffect::make_for_shader(d["source"].as_str().unwrap(), None).expect("SkSL");
                self.effects.insert(id, e);
            }
            "path" => {
                self.paths.insert(id, Path::from_svg(d["svg"].as_str().unwrap()).expect("path"));
            }
            "imageShader" => {
                let m = matrix(&d["matrix"]);
                let image = &self.images[&d["image"].as_u64().unwrap()];
                let s = image.to_shader((tile(&d["tx"]), tile(&d["ty"])), sampling(&d["filter"], &d["mip"]), &m).unwrap();
                self.shaders.insert(id, s);
            }
            "effectShader" => {
                let bytes: Vec<u8> = floats(&d["uniforms"]).iter().flat_map(|x| x.to_ne_bytes()).collect();
                let children: Vec<_> =
                    d["children"].as_array().unwrap().iter().map(|c| self.shaders[&c.as_u64().unwrap()].clone().into()).collect();
                let e = &self.effects[&d["effect"].as_u64().unwrap()];
                self.shaders.insert(id, e.make_shader(Data::new_copy(&bytes), &children, None).expect("effect shader"));
            }
            "linear" | "radial" => {
                let colors: Vec<Color> = d["colors"].as_array().unwrap().iter().map(color).collect();
                let stops = floats(&d["stops"]);
                let pos = if stops.is_empty() { None } else { Some(&stops[..]) };
                let a = floats(&d["a"]);
                let m = if d["matrix"].is_null() { None } else { Some(matrix(&d["matrix"])) };
                #[allow(deprecated)]
                let s = if d["kind"] == "linear" {
                    let b = floats(&d["b"]);
                    gradient_shader::linear((Point::new(a[0], a[1]), Point::new(b[0], b[1])), &colors[..], pos, tile(&d["tile"]), None, m.as_ref())
                } else {
                    gradient_shader::radial(Point::new(a[0], a[1]), f(&d["r"]), &colors[..], pos, tile(&d["tile"]), None, m.as_ref())
                };
                self.shaders.insert(id, s.unwrap());
            }
            "runtime" => {
                let e = self.effects[&d["effect"].as_u64().unwrap()].clone();
                let u = floats(&d["uniforms"]);
                let inputs: Vec<Option<ImageFilter>> = d["inputs"].as_array().unwrap().iter().map(|v| self.filter(v)).collect();
                let raw: Vec<_> = inputs
                    .iter()
                    .map(|i| i.as_ref().map_or(std::ptr::null_mut(), |x| x.inner() as *const _ as *mut c_void))
                    .collect();
                let made = unsafe {
                    mc_runtime_filter(
                        e.inner() as *const _ as *mut c_void, u.as_ptr(), (u.len() / 4) as i32, f(&d["reach"]), raw.as_ptr(), raw.len() as i32,
                    )
                };
                self.filters.insert(id, ImageFilter::wrap(made.cast()).expect("runtime filter"));
            }
            "crop" => {
                let made = image_filters::crop(rect(&d["rect"]), tile(&d["tile"]), self.filter(&d["input"]));
                self.filters.insert(id, made.unwrap());
            }
            "pictureShader" => {
                let m = if d["matrix"].is_null() { None } else { Some(matrix(&d["matrix"])) };
                let r = rect(&d["rect"]);
                let filter = if d["filter"].as_u64() == Some(1) { FilterMode::Linear } else { FilterMode::Nearest };
                let made = self.pictures[&d["picture"].as_u64().unwrap()].to_shader((tile(&d["tx"]), tile(&d["ty"])), filter, m.as_ref(), Some(&r));
                self.shaders.insert(id, made);
            }
            "blur" => {
                let s = f(&d["sigma"]);
                let crop: image_filters::CropRect = if d["crop"].is_null() { None.into() } else { rect(&d["crop"]).into() };
                self.filters.insert(id, image_filters::blur((s, s), tile(&d["tile"]), self.filter(&d["input"]), crop).unwrap());
            }
            "shadow" => {
                let s = f(&d["sigma"]);
                let c = Color4f::from(color(&d["color"]));
                let made = image_filters::drop_shadow((f(&d["dx"]), f(&d["dy"])), (s, s), c, None, self.filter(&d["input"]), None);
                self.filters.insert(id, made.unwrap());
            }
            "offset" => {
                self.filters.insert(id, image_filters::offset((f(&d["dx"]), f(&d["dy"])), None, None).unwrap());
            }
            "blendFilter" => {
                let made = image_filters::blend(blend(&d["mode"]), self.filter(&d["back"]), self.filter(&d["front"]), None);
                self.filters.insert(id, made.unwrap());
            }
            "pictureFilter" => {
                let r = rect(&d["rect"]);
                let made = image_filters::picture(self.pictures[&d["picture"].as_u64().unwrap()].clone(), Some(&r));
                self.filters.insert(id, made.unwrap());
            }
            "picture" => {
                let mut recorder = PictureRecorder::new();
                let canvas = recorder.begin_recording(rect(&d["bounds"]), false);
                self.play(canvas, &d["ops"]);
                self.pictures.insert(id, recorder.finish_recording_as_picture(None).unwrap());
            }
            "paragraph" => {
                let s = &d["style"];
                let strut = &s["strutStyle"];
                let mut ps = textlayout::ParagraphStyle::new();
                ps.set_text_align(
                    [textlayout::TextAlign::Left, textlayout::TextAlign::Right, textlayout::TextAlign::Center]
                        [s["textAlign"].as_u64().unwrap() as usize],
                );
                if s["disableHinting"].as_bool() == Some(true) {
                    ps.turn_hinting_off();
                }
                ps.set_text_style(&self.text_style(&s["textStyle"]));
                let mut st = textlayout::StrutStyle::new();
                let families: Vec<String> =
                    strut["fontFamilies"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
                st.set_font_families(&families);
                st.set_font_style(font(&strut["fontStyle"]));
                st.set_font_size(f(&strut["fontSize"]));
                st.set_height(f(&strut["heightMultiplier"]));
                st.set_height_override(true);
                st.set_half_leading(strut["halfLeading"].as_bool().unwrap());
                st.set_strut_enabled(true);
                st.set_force_strut_height(strut["forceStrutHeight"].as_bool().unwrap());
                ps.set_strut_style(st);
                let mut b = textlayout::ParagraphBuilder::new(&ps, self.fonts.clone().unwrap());
                let mut ts = self.text_style(&d["pushed"]);
                if !d["paint"].is_null() {
                    ts.set_foreground_paint(&self.paint(&d["paint"]));
                }
                b.push_style(&ts);
                b.add_text(d["text"].as_str().unwrap());
                let mut p = b.build();
                p.layout(f(&d["width"]));
                let said = (p.height(), p.longest_line());
                let want = (f(&d["height"]), f(&d["longest"]));
                if (said.0 - want.0).abs() > 1.0 || (said.1 - want.1).abs() > 1.5 {
                    println!("  text {:?}: native {:?}, CanvasKit {:?}", d["text"].as_str().unwrap(), said, want);
                }
                self.paragraphs.insert(id, p);
            }
            other => panic!("unknown definition {other}"),
        }
    }

    fn play(&self, canvas: &Canvas, ops: &Value) {
        for op in ops.as_array().unwrap() {
            let a = op.as_array().unwrap();
            match a[0].as_str().unwrap() {
                "save" => {
                    canvas.save();
                }
                "saveLayer" => {
                    let paint = if a[1].is_null() { None } else { Some(self.paint(&a[1])) };
                    let bounds = if a[2].is_null() { None } else { Some(rect(&a[2])) };
                    let mut rec = SaveLayerRec::default();
                    if let Some(p) = &paint {
                        rec = rec.paint(p);
                    }
                    if let Some(b) = &bounds {
                        rec = rec.bounds(b);
                    }
                    canvas.save_layer(&rec);
                }
                "restore" => {
                    canvas.restore();
                }
                "translate" => {
                    canvas.translate((f(&a[1]), f(&a[2])));
                }
                "scale" => {
                    canvas.scale((f(&a[1]), f(&a[2])));
                }
                "concat" => {
                    canvas.concat(&matrix(&a[1]));
                }
                "clipRect" => {
                    canvas.clip_rect(rect(&a[1]), clip(&a[2]), a[3].as_bool());
                }
                "clipPath" => {
                    canvas.clip_path(&self.paths[&a[1].as_u64().unwrap()], clip(&a[2]), a[3].as_bool());
                }
                "drawPaint" => {
                    canvas.draw_paint(&self.paint(&a[1]));
                }
                "drawColor" => {
                    canvas.draw_color(color(&a[1]), None);
                }
                "drawPicture" => {
                    canvas.draw_picture(&self.pictures[&a[1].as_u64().unwrap()], None, None);
                }
                "drawRect" => {
                    canvas.draw_rect(rect(&a[1]), &self.paint(&a[2]));
                }
                "drawRRect" => {
                    canvas.draw_rrect(RRect::new_rect_xy(rect(&a[1]), f(&a[2]), f(&a[3])), &self.paint(&a[4]));
                }
                "drawPath" => {
                    canvas.draw_path(&self.paths[&a[1].as_u64().unwrap()], &self.paint(&a[2]));
                }
                "drawImageRect" => {
                    let src = rect(&a[2]);
                    canvas.draw_image_rect_with_sampling_options(
                        &self.images[&a[1].as_u64().unwrap()],
                        Some((&src, skia_safe::canvas::SrcRectConstraint::Strict)),
                        rect(&a[3]),
                        sampling(&a[4], &a[5]),
                        &self.paint(&a[6]),
                    );
                }
                "drawImage" => {
                    canvas.draw_image_with_sampling_options(
                        &self.images[&a[1].as_u64().unwrap()],
                        (f(&a[2]), f(&a[3])),
                        sampling(&a[4], &a[5]),
                        Some(&self.paint(&a[6])),
                    );
                }
                "paragraph" => {
                    self.paragraphs[&a[1].as_u64().unwrap()].paint(canvas, Point::new(f(&a[2]), f(&a[3])));
                }
                other => panic!("unknown call {other}"),
            }
        }
    }
}

fn clip(v: &Value) -> ClipOp {
    if v.as_u64() == Some(0) { ClipOp::Difference } else { ClipOp::Intersect }
}
fn font(v: &Value) -> FontStyle {
    let slant = if v["slant"].as_u64() == Some(1) { font_style::Slant::Italic } else { font_style::Slant::Upright };
    FontStyle::new((v["weight"].as_i64().unwrap() as i32).into(), font_style::Width::NORMAL, slant)
}

/// A GLES context without a window, on Mesa's software renderer.
fn gl_context() -> gpu::DirectContext {
    use khronos_egl as egl;
    let lib = unsafe { egl::DynamicInstance::<egl::EGL1_4>::load_required().expect("libEGL") };
    let display = unsafe { lib.get_display(egl::DEFAULT_DISPLAY).expect("display") };
    lib.initialize(display).expect("initialize");
    lib.bind_api(egl::OPENGL_ES_API).unwrap();
    let config = lib
        .choose_first_config(display, &[egl::SURFACE_TYPE, egl::PBUFFER_BIT, egl::RENDERABLE_TYPE, egl::OPENGL_ES3_BIT,
            egl::RED_SIZE, 8, egl::GREEN_SIZE, 8, egl::BLUE_SIZE, 8, egl::ALPHA_SIZE, 8, egl::NONE])
        .unwrap()
        .expect("config");
    let context = lib.create_context(display, config, None, &[egl::CONTEXT_CLIENT_VERSION, 3, egl::NONE]).unwrap();
    let surface = lib.create_pbuffer_surface(display, config, &[egl::WIDTH, 16, egl::HEIGHT, 16, egl::NONE]).unwrap();
    lib.make_current(display, Some(surface), Some(surface), Some(context)).unwrap();
    let interface = gpu::gl::Interface::new_load_with(|name| {
        lib.get_proc_address(name).map_or(std::ptr::null(), |p| p as *const _)
    })
    .expect("GL interface");
    std::mem::forget(lib);
    gpu::direct_contexts::make_gl(interface, None).expect("Ganesh")
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let input: Value = serde_json::from_slice(&std::fs::read(&args[1]).unwrap()).unwrap();
    let out = &args[2];
    let mut gl = if args[3] == "gl" { Some(gl_context()) } else { None };

    let mut store = Store::default();
    let mut provider = textlayout::TypefaceFontProvider::new();
    for face in input["fonts"].as_array().unwrap() {
        let bytes = std::fs::read(face["path"].as_str().unwrap()).unwrap();
        let typeface = FontMgr::new().new_from_data(&bytes, None).expect("font");
        provider.register_typeface(typeface, face["family"].as_str().unwrap());
    }
    let mut fonts = textlayout::FontCollection::new();
    fonts.set_default_font_manager(FontMgr::new(), None);
    fonts.set_asset_font_manager(Some(provider.into()));
    fonts.enable_font_fallback();
    store.fonts = Some(fonts);

    for image in input["images"].as_array().unwrap() {
        let (w, h) = (image["w"].as_i64().unwrap() as i32, image["h"].as_i64().unwrap() as i32);
        let bytes = std::fs::read(image["path"].as_str().unwrap()).unwrap();
        let kind = if image["opaque"].as_bool() == Some(true) { AlphaType::Opaque } else { AlphaType::Unpremul };
        let info = ImageInfo::new((w, h), ColorType::RGBA8888, kind, None);
        let made = images::raster_from_data(&info, Data::new_copy(&bytes), (w * 4) as usize).unwrap();
        store.images.insert(image["id"].as_u64().unwrap(), made);
    }
    for (i, case) in input["cases"].as_array().unwrap().iter().enumerate() {
        for d in case["defs"].as_array().unwrap() {
            store.define(d);
        }
        let (w, h) = (case["w"].as_i64().unwrap() as i32, case["h"].as_i64().unwrap() as i32);
        let info = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Premul, None);
        let mut surface: Surface = match &mut gl {
            Some(ctx) => gpu::surfaces::render_target(ctx, gpu::Budgeted::Yes, &info, None, None, None, None, None).unwrap(),
            None => skia_safe::surfaces::raster(&info, None, None).unwrap(),
        };
        surface.canvas().clear(Color::TRANSPARENT);
        let depth = surface.canvas().save_count();
        store.play(surface.canvas(), &case["ops"]);
        assert_eq!(depth, surface.canvas().save_count(), "unbalanced save/restore in {}", case["name"]);
        if let Some(ctx) = &mut gl {
            ctx.flush_and_submit();
        }
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        let straight = ImageInfo::new((w, h), ColorType::RGBA8888, AlphaType::Unpremul, None);
        assert!(surface.read_pixels(&straight, &mut pixels, (w * 4) as usize, (0, 0)));
        std::fs::write(format!("{out}/{i}.rgba"), pixels).unwrap();
        // Definitions belong to one case; only images, compiled effects and fonts are shared.
        store.shaders.clear();
        store.filters.clear();
        store.pictures.clear();
        store.paths.clear();
        if let Some(ctx) = &mut gl {
            ctx.purge_unlocked_resources(gpu::PurgeResourceOptions::AllResources);
        }
    }
}
