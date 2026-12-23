// skia-safe has no binding for runtime-shader filters with several children and
// a sample radius. This is the call react-native-skia makes in
// JsiSkImageFilterFactory::MakeRuntimeShaderWithChildren.
#include <string_view>
#include <vector>

#include "include/core/SkImageFilter.h"
#include "include/effects/SkImageFilters.h"
#include "include/effects/SkRuntimeEffect.h"

extern "C" SkImageFilter *mc_runtime_filter(SkRuntimeEffect *effect, const float *uniforms, int vec4s, float radius,
                                            SkImageFilter *const *inputs, int count) {
  static const char *kNames[] = {"image", "aux", "mask"};
  SkRuntimeShaderBuilder builder(sk_ref_sp(effect));
  for (int i = 0; i < vec4s; i++) {
    std::string name = "u" + std::to_string(i);
    builder.uniform(name.c_str()).set(uniforms + i * 4, 4);
  }
  std::vector<std::string_view> names;
  std::vector<sk_sp<SkImageFilter>> filters;
  for (int i = 0; i < count; i++) {
    names.push_back(kNames[i]);
    filters.push_back(sk_ref_sp(inputs[i]));
  }
  return SkImageFilters::RuntimeShader(builder, radius, names.data(), filters.data(), count).release();
}
