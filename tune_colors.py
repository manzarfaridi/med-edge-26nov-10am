import math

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
    
    in_gamut = (0.0 <= r <= 1.0) and (0.0 <= g <= 1.0) and (0.0 <= b <= 1.0)
    return r, g, b, in_gamut

test_gamut = {
    "brand-teal": (0.58, 0.085, 185),
    "brand-teal-dark": (0.42, 0.060, 185),
    "status-warning-bg": (0.95, 0.035, 85),
    "status-warning-text": (0.35, 0.060, 85),
    "status-danger-bg": (0.94, 0.025, 25),
    "status-danger-text": (0.36, 0.080, 25),
}

for name, (l, c, h) in test_gamut.items():
    r, g, b, in_gamut = oklch_to_srgb(l, c, h)
    print(f"{name:20}: sRGB=({r:.3f}, {g:.3f}, {b:.3f}) in_gamut={in_gamut}")
