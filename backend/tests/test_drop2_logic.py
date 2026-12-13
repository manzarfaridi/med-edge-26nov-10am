# Drop 2 logic tests: file safety, view-as rules, product link safety, new feature switch.
# Pure Python (needs Pillow, which the backend already requires):  python -m unittest tests.test_drop2_logic -v
import io
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import media_store as ms  # noqa: E402
import permissions as perm  # noqa: E402
import view_as as va  # noqa: E402


def png_bytes(size=(10, 10), color=(200, 30, 30)):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "PNG")
    return buf.getvalue()


class DetectKindTests(unittest.TestCase):
    def test_real_types_are_recognised_by_their_first_bytes(self):
        self.assertEqual(ms.detect_kind(b"\xff\xd8\xff\xe0abc")[:2], ("image", "jpg"))
        self.assertEqual(ms.detect_kind(png_bytes()[:16])[:2], ("image", "png"))
        self.assertEqual(ms.detect_kind(b"RIFF\x00\x00\x00\x00WEBPVP8 ")[:2], ("image", "webp"))
        self.assertEqual(ms.detect_kind(b"%PDF-1.7\n")[:2], ("pdf", "pdf"))

    def test_everything_else_is_refused(self):
        for head in (b"<svg xmlns=", b"<html><script>", b"MZ\x90\x00", b"GIF89a", b"PK\x03\x04", b"", b"RIFF\x00\x00\x00\x00WAVEfmt "):
            self.assertIsNone(ms.detect_kind(head), head)


class FilenameAndPathTests(unittest.TestCase):
    def test_filename_is_harmless(self):
        self.assertEqual(ms.clean_filename("../../etc/passwd"), "passwd")
        self.assertEqual(ms.clean_filename("C:\\temp\\brochure v2.pdf"), "brochure v2.pdf")
        self.assertEqual(ms.clean_filename('a"b<script>.jpg'), "abscript.jpg")
        self.assertEqual(ms.clean_filename(""), "file")
        self.assertEqual(ms.clean_filename(None), "file")
        self.assertLessEqual(len(ms.clean_filename("x" * 500 + ".pdf")), 100)

    def test_disk_path_cannot_escape_the_media_folder(self):
        cid, mid = "a" * 24, "b" * 32
        p = ms.media_path(cid, mid, "png")
        self.assertEqual(p.parent.name, cid)
        self.assertTrue(str(p).startswith(str(ms.MEDIA_DIR)))
        for bad in (("../x", mid, "png"), (cid, "../../etc/passwd", "png"), (cid, mid, "php"), (cid, mid, "png/../x"), ("", mid, "png"), (cid, "B" * 32, "png")):
            with self.assertRaises(ValueError):
                ms.media_path(*bad)


class PdfScreenTests(unittest.TestCase):
    def test_script_and_launch_actions_are_flagged(self):
        self.assertTrue(ms.pdf_is_risky(b"%PDF-1.4 /JavaScript (app.alert(1))"))
        self.assertTrue(ms.pdf_is_risky(b"%PDF-1.4 /Launch /Win"))
        self.assertTrue(ms.pdf_is_risky(b"%PDF-1.4 /EmbeddedFile"))
        self.assertFalse(ms.pdf_is_risky(b"%PDF-1.4 plain brochure text"))


class ImageProcessingTests(unittest.TestCase):
    def test_valid_image_is_reencoded_and_shrunk(self):
        out, w, h = ms.process_image(png_bytes((3000, 1500)), "png")
        self.assertEqual(max(w, h), ms.MAX_SIDE)
        self.assertEqual(ms.detect_kind(out[:16])[1], "png")

    def test_small_image_keeps_its_size(self):
        _, w, h = ms.process_image(png_bytes((40, 20)), "png")
        self.assertEqual((w, h), (40, 20))

    def test_png_header_with_garbage_is_not_an_image(self):
        with self.assertRaises(ValueError):
            ms.process_image(b"\x89PNG\r\n\x1a\n" + b"not really a picture" * 20, "png")

    def test_pdf_or_text_renamed_as_image_is_not_an_image(self):
        for blob in (b"%PDF-1.4 hello", b"<script>alert(1)</script>"):
            with self.assertRaises(ValueError):
                ms.process_image(blob, "jpg")

    def test_jpeg_output_drops_metadata_and_transparency(self):
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGBA", (30, 30), (1, 2, 3, 128)).save(buf, "PNG")
        out, _, _ = ms.process_image(buf.getvalue(), "jpg")
        self.assertEqual(ms.detect_kind(out[:16])[1], "jpg")


class MediaLinkTests(unittest.TestCase):
    def test_links_a_company_may_put_on_a_product(self):
        for ok in ("", "https://example.com/a.pdf", "http://example.com", "/api/media/" + "a" * 32):
            self.assertTrue(ms.is_safe_media_url(ok), ok)
        for bad in ("javascript:alert(1)", "JavaScript:alert(1)", "data:text/html;base64,AAAA", "//evil.com/x", "/api/media/../../x",
                    "/api/media/" + "A" * 32, "/api/company/products", "ftp://x.com/f", "https://x.com/ onerror=1", "https://x.com/\"><script>"):
            self.assertFalse(ms.is_safe_media_url(bad), bad)


class ViewAsTests(unittest.TestCase):
    def test_claims_are_short_lived_and_name_the_admin(self):
        now = datetime(2026, 11, 26, 12, 0, tzinfo=timezone.utc)
        c = va.view_as_claims("user1", "admin1", "co1", "jti1", now)
        self.assertEqual((c["sub"], c["vas"], c["cid"], c["jti"]), ("user1", "admin1", "co1", "jti1"))
        self.assertEqual(c["exp"] - now, timedelta(minutes=30))

    def test_normal_tokens_are_not_touched(self):
        self.assertEqual(va.view_as_decision("POST", "/api/company/products", {"sub": "x"}), "pass")
        self.assertEqual(va.view_as_decision("DELETE", "/api/admin/products/1", {}), "pass")

    def test_view_as_can_only_read(self):
        claims = {"sub": "x", "vas": "admin1"}
        for method in ("POST", "PUT", "DELETE", "PATCH", "post"):
            self.assertEqual(va.view_as_decision(method, "/api/company/products", claims), "block", method)
        self.assertEqual(va.view_as_decision("GET", "/api/company/products", claims), "allow_log")
        self.assertEqual(va.view_as_decision("GET", "/api/distributor/leads", claims), "allow_log")
        self.assertEqual(va.view_as_decision("GET", "/api/media/abc", claims), "allow")
        self.assertEqual(va.view_as_decision("GET", "/api/auth/me", claims), "allow")
        self.assertEqual(va.view_as_decision("HEAD", "/api/auth/me", claims), "allow")


class FeatureTests(unittest.TestCase):
    def test_auto_publish_is_off_unless_the_admin_turns_it_on(self):
        self.assertFalse(perm.feature_enabled("company", None, "auto_publish"))
        self.assertFalse(perm.feature_enabled("company", {}, "auto_publish"))
        self.assertTrue(perm.feature_enabled("company", {"auto_publish": True}, "auto_publish"))
        self.assertTrue(perm.feature_enabled("company", None, "manage_products"))

    def test_effective_features_lists_every_switch(self):
        eff = perm.effective_features("company", {"upload_media": False, "bogus": True})
        self.assertEqual(set(eff), set(perm.FEATURES["company"]))
        self.assertFalse(eff["upload_media"])
        self.assertNotIn("bogus", eff)


if __name__ == "__main__":
    unittest.main()
