import json
import math

# OKLCH converter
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
    
    in_gamut = (0.0 <= r <= 1.0001) and (0.0 <= g <= 1.0001) and (0.0 <= b <= 1.0001)
    r_c = max(0.0, min(1.0, r))
    g_c = max(0.0, min(1.0, g))
    b_c = max(0.0, min(1.0, b))
    return r_c, g_c, b_c, in_gamut

def relative_luminance(r, g, b):
    def channel_lum(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r_l = channel_lum(r)
    g_l = channel_lum(g)
    b_l = channel_lum(b)
    return 0.2126 * r_l + 0.7152 * g_l + 0.0722 * b_l

def contrast_ratio(lum1, lum2):
    l_light = max(lum1, lum2)
    l_dark = min(lum1, lum2)
    return (l_light + 0.05) / (l_dark + 0.05)

# Test colors
colors = {
    "surface-page": (0.985, 0.004, 245),      # oklch(0.985 0.004 245)
    "surface-card": (1.000, 0.000, 0),        # oklch(1.0 0 0)
    "surface-navy-hero": (0.220, 0.045, 245), # oklch(0.22 0.045 245) - navy base
    "surface-navy-dark": (0.160, 0.038, 250), # oklch(0.16 0.038 250)
    "surface-teal-soft": (0.950, 0.030, 185), # oklch(0.95 0.03 185)
    "text-primary-on-light": (0.20, 0.025, 245), # oklch(0.20 0.025 245)
    "text-secondary-on-light": (0.44, 0.020, 245), # oklch(0.44 0.020 245)
    "text-on-dark": (0.99, 0.002, 245),       # oklch(0.99 0.002 245)
    "text-muted-on-dark": (0.84, 0.015, 245), # oklch(0.84 0.015 245)
    "brand-navy": (0.24, 0.055, 245),         # oklch(0.24 0.055 245)
    "brand-teal": (0.58, 0.125, 185),         # oklch(0.58 0.125 185)
    "brand-teal-dark": (0.42, 0.110, 185),    # oklch(0.42 0.110 185) for text/contrast
    "whatsapp-green": (0.54, 0.160, 142),     # oklch(0.54 0.160 142)
    "whatsapp-text": (1.0, 0.0, 0),
    "border-subtle": (0.89, 0.008, 245),
    "status-success-bg": (0.94, 0.05, 145),
    "status-success-text": (0.32, 0.09, 145),
    "status-warning-bg": (0.95, 0.06, 85),
    "status-warning-text": (0.35, 0.09, 85),
    "status-danger-bg": (0.94, 0.06, 25),
    "status-danger-text": (0.36, 0.13, 25),
}

for name, (l, c, h) in colors.items():
    r, g, b, in_gamut = oklch_to_srgb(l, c, h)
    lum = relative_luminance(r, g, b)
    print(f"{name:25}: sRGB=({r:.3f}, {g:.3f}, {b:.3f}) in_gamut={in_gamut} lum={lum:.4f}")

# Check key contrast pairs
pairs = [
    ("text-primary-on-light", "surface-page"),
    ("text-primary-on-light", "surface-card"),
    ("text-secondary-on-light", "surface-card"),
    ("brand-teal-dark", "surface-card"),
    ("text-on-dark", "surface-navy-hero"),
    ("text-muted-on-dark", "surface-navy-hero"),
    ("text-on-dark", "surface-navy-dark"),
    ("whatsapp-text", "whatsapp-green"),
    ("text-on-dark", "brand-navy"),
]

print("\n--- Contrast Ratios ---")
for fg, bg in pairs:
    r1, g1, b1, _ = oklch_to_srgb(*colors[fg])
    r2, g2, b2, _ = oklch_to_srgb(*colors[bg])
    lum1 = relative_luminance(r1, g1, b1)
    lum2 = relative_luminance(r2, g2, b2)
    cr = contrast_ratio(lum1, lum2)
    status = "PASS (AAA)" if cr >= 7.0 else ("PASS (AA)" if cr >= 4.5 else "FAIL")
    print(f"{fg:25} on {bg:20} -> {cr:.2f}:1 [{status}]")
