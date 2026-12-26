/**
 * Convert the existing directional and shadow lighting to the few inks used
 * for each surface. Values are display colours written straight to the plate,
 * before the distance wash. No colour lookup texture or extra scene draw.
 */
export const printColors = /* glsl */ `
  vec3 reflected = max(gl_FragColor.rgb, vec3(0.));
  float value = dot(reflected,vec3(.24,.68,.08));
  vec3 cream = vec3(.988,.941,.845);
  vec3 darkBlue = vec3(.265,.39,.48);
  vec3 skyBlue = vec3(.575,.693,.749);
  vec3 inkColor;
  #if defined(PRINT_SNOW)
    // Three steps, with a narrower sunlit lip on the windward face.
    float face = smoothstep(.41,.50,value);
    float crust = smoothstep(.72,.88,value);
    inkColor = mix(vec3(.36,.50,.603),skyBlue,smoothstep(.13,.39,value));
    inkColor = mix(inkColor,vec3(.864,.863,.805),face);
    inkColor = mix(inkColor,cream,crust);
    inkColor += .043*(clamp(value,.15,1.5)-.85);
  #elif defined(PRINT_ALP)
    // Dark slate outcrops against large cool facets and warm paper peaks.
    float plane = smoothstep(.21,.27,value);
    inkColor = mix(darkBlue,skyBlue,plane);
    inkColor = mix(inkColor,vec3(.756,.811,.806),smoothstep(.52,.63,value));
    inkColor = mix(inkColor,cream,smoothstep(.91,1.08,value));
    inkColor *= 1.0 - .32*cliff;
    inkColor -= .095*(1.-smoothstep(.0,.075,abs(cliff-.5)));
  #elif defined(PRINT_FIR)
    // Needles, the underside of a branch, its snow load and a clear rim.
    vec3 green = mix(vec3(.088,.139,.152),vec3(.23,.305,.306),smoothstep(.018,.09,value));
    inkColor = mix(green,vec3(.469,.563,.61),smoothstep(.112,.19,value));
    inkColor = mix(inkColor,vec3(.797,.829,.799),smoothstep(.34,.42,value));
    inkColor = mix(inkColor,cream,smoothstep(.61,.72,value));
    inkColor = mix(inkColor,vec3(.274,.187,.138),smoothstep(.012,.053,reflected.r-reflected.g)*(1.-smoothstep(.10,.16,value)));
  #else
    // Retain the actual colours of Hunter, gear and signs. Separate folds
    // into flat bands, with a small lift to keep the dark fabrics readable.
    vec3 dye = sqrt(reflected);
    float light = sqrt(value);
    float stepLight = .06+.095*floor(light*10.+.35);
    inkColor = dye*mix(1.,stepLight/max(.08,light),.72);
    inkColor = mix(inkColor,cream,smoothstep(.75,1.14,value)*.77);
    inkColor = clamp(inkColor,vec3(.093,.105,.116),cream);
  #endif
`;
