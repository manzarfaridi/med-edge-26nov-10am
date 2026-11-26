import json
import math
import re
import sys

def parse_oklch(s):
    # e.g. oklch(0.985 0.004 245) or oklch(1.0 0 0)
    m = re.search(r"oklch\(\s*([\d\.]+)\s+([\d\.]+)\s+([\d\.]+)\s*\)", s)
    if not m:
        return None
    return float(m.group(1)), float(m.group(2)), float(m.group(3))

def oklch_to_srgb(l, c, h):
    hr = math.radians(h)
    a = c * math.cos(hr)
    b = c * math.sin(hr)
    
    l_ = l + 0.3963377774 * a + 0.2158037573 * b
    m_ = l - 0.1055613458 * a - 0.0638541728 * b
    s_ = l - 0.0894841775 * a - 1.2914855480 * b
    
    l3 = l_**3
    m3 = m_**3
    s3 = s_**3
    
    r_linear = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3
    g_linear = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3
    b_linear = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3
    
    def to_srgb(x):
        if x <= 0.0031308:
            return 12.92 * x
        else:
            return 1.055 * (max(0.0, x) ** (1.0 / 2.4)) - 0.055

    r = to_srgb(r_linear)
    g = to_srgb(g_linear)
    b = to_srgb(b_linear)
    
    eps = 0.005
    in_gamut = (-eps <= r <= 1.0 + eps) and (-eps <= g <= 1.0 + eps) and (-eps <= b <= 1.0 + eps)
    r_c = max(0.0, min(1.0, r))
    g_c = max(0.0, min(1.0, g))
    b_c = max(0.0, min(1.0, b))
    return r_c, g_c, b_c, in_gamut

def relative_luminance(r, g, b):
    def channel_lum(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * channel_lum(r) + 0.7152 * channel_lum(g) + 0.0722 * channel_lum(b)

def contrast_ratio(lum1, lum2):
    return (max(lum1, lum2) + 0.05) / (min(lum1, lum2) + 0.05)

with open("/app/design_guidelines.json") as f:
    data = json.load(f)

print("JSON successfully loaded.")
print(f"Top-level 'build_now': {data.get('build_now')}")

palette = data["visual_foundations"]["color_palette_oklch"]
colors_extracted = {}

for category, subdict in palette.items():
    for name, val in subdict.items():
        parsed = parse_oklch(str(val))
        if parsed:
            colors_extracted[f"{category}.{name}"] = parsed

print(f"Parsed {len(colors_extracted)} OKLCH colors.")

gamut_failures = 0
for name, (l, c, h) in colors_extracted.items():
    r, g, b, in_gamut = oklch_to_srgb(l, c, h)
    if not in_gamut:
        print(f"WARNING: Out of sRGB gamut: {name} = ({l}, {c}, {h}) -> sRGB({r:.3f}, {g:.3f}, {b:.3f})")
        gamut_failures += 1

if gamut_failures == 0:
    print("ALL OKLCH colors are comfortably within the sRGB gamut!")

# Contrast verification
pairs_to_check = [
    ("text.primary_on_light", "surface.page"),
    ("text.primary_on_light", "surface.card"),
    ("text.secondary_on_light", "surface.card"),
    ("brand.teal_dark_text", "surface.card"),
    ("text.primary_on_dark", "surface.navy_hero"),
    ("text.secondary_on_dark", "surface.navy_hero"),
    ("text.primary_on_dark", "brand.navy_primary"),
    ("text.white", "brand.whatsapp_green"),
    ("status.success_text", "status.success_bg"),
    ("status.warning_text", "status.warning_bg"),
    ("status.danger_text", "status.danger_bg"),
]

print("\n--- Contrast Ratios Verification ---")
contrast_failures = 0
for fg_name, bg_name in pairs_to_check:
    fg = colors_extracted[fg_name]
    bg = colors_extracted[bg_name]
    r1, g1, b1, _ = oklch_to_srgb(*fg)
    r2, g2, b2, _ = oklch_to_srgb(*bg)
    cr = contrast_ratio(relative_luminance(r1, g1, b1), relative_luminance(r2, g2, b2))
    status = "AAA" if cr >= 7.0 else ("AA" if cr >= 4.5 else "FAIL")
    print(f"{fg_name} on {bg_name} -> {cr:.2f}:1 [{status}]")
    if cr < 4.5:
        contrast_failures += 1

if contrast_failures == 0:
    print("\nALL verified color pairs pass WCAG 2.2 AA / AAA standards!")
