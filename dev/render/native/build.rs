fn main() {
    let root = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let skia = format!("{root}/../../../node_modules/@shopify/react-native-skia/cpp/skia");
    println!("cargo:rerun-if-changed=src/shim.cpp");
    cc::Build::new().cpp(true).std("c++20").include(skia).file("src/shim.cpp").warnings(false).compile("mcshim");
}
