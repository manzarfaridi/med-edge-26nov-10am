# Seeds 10 sample products (only when the catalog is empty) + default site settings.
# Prices, specs and details are SAMPLE data - edit or delete them from /admin.
import json

from auth import hash_password, verify_password
from catalog import get_settings
from config import ADMIN_EMAIL, ADMIN_PASSWORD
from database import db
from models import Product, User

SUTURE_COMPARE = json.dumps([
    {"parameter": "Material", "this_product": "Braided polyglactin 910", "alternative": "Monofilament polydioxanone"},
    {"parameter": "Absorption", "this_product": "Approx. 56-70 days", "alternative": "Approx. 180-210 days"},
    {"parameter": "Handling", "this_product": "Excellent knot security", "alternative": "Smooth tissue passage"},
])

SAMPLE_PRODUCTS = [
    dict(product_name="Vicryl Plus 2-0 Antibacterial Suture", company_name="Ethicon", main_category="Surgical Sutures",
         sub_category="Absorbable Sutures", is_company_authenticated=True, mrp_price=5850, supply_price=4300, tax_percentage=12,
         image_url_1="/images/suture-1.jpg", image_url_2="/images/suture-2.jpg", image_url_3="/images/suture-4.jpg",
         brief_info="Triclosan-coated braided absorbable suture for general soft tissue approximation. Box of 12 foils, 90 cm, 1/2 circle round body needle.",
         full_specifications="Material: Polyglactin 910 with triclosan coating\nSize: USP 2-0\nLength: 90 cm\nNeedle: 1/2 circle, 26 mm, round body\nPack: 12 foils per box\nSterile: Yes (EO)",
         suture_profile_details="Type: Synthetic, braided, absorbable\nNeedle curvature: 1/2 circle\nNeedle point: Round body (taper point)\nColour: Violet",
         comparison_specs_json=SUTURE_COMPARE, supplier_contact_details="Med-Edge Sales Desk - available on WhatsApp"),
    dict(product_name="Prolene 3-0 Polypropylene Suture", company_name="Ethicon", main_category="Surgical Sutures",
         sub_category="Non-Absorbable Sutures", is_company_authenticated=True, mrp_price=6240, supply_price=4650, tax_percentage=12,
         image_url_1="/images/suture-2.jpg", image_url_2="/images/suture-1.jpg",
         brief_info="Monofilament non-absorbable polypropylene suture for cardiovascular and general closure. Box of 12, 90 cm, blue.",
         full_specifications="Material: Polypropylene\nSize: USP 3-0\nLength: 90 cm\nNeedle: 1/2 circle, 26 mm, round body\nPack: 12 foils per box",
         suture_profile_details="Type: Synthetic, monofilament, non-absorbable\nNeedle curvature: 1/2 circle\nColour: Blue"),
    dict(product_name="Ethilon 4-0 Nylon Suture", company_name="Ethicon", main_category="Surgical Sutures",
         sub_category="Non-Absorbable Sutures", is_company_authenticated=True, mrp_price=3980, supply_price=2900, tax_percentage=12,
         image_url_1="/images/suture-3.jpg", image_url_2="/images/suture-4.jpg",
         brief_info="Monofilament nylon suture for skin closure with minimal tissue reaction. Box of 12, 45 cm, 3/8 circle reverse cutting.",
         full_specifications="Material: Polyamide (Nylon)\nSize: USP 4-0\nLength: 45 cm\nNeedle: 3/8 circle, 19 mm, reverse cutting\nPack: 12 foils per box",
         suture_profile_details="Type: Synthetic, monofilament, non-absorbable\nNeedle curvature: 3/8 circle\nNeedle point: Reverse cutting\nColour: Black"),
    dict(product_name="Monocryl 3-0 Poliglecaprone Suture", company_name="Ethicon", main_category="Surgical Sutures",
         sub_category="Absorbable Sutures", is_company_authenticated=True, mrp_price=7120, supply_price=5300, tax_percentage=12,
         image_url_1="/images/suture-4.jpg", image_url_2="/images/suture-1.jpg",
         brief_info="Monofilament absorbable suture ideal for subcuticular skin closure. Box of 12, 70 cm, 3/8 circle reverse cutting.",
         full_specifications="Material: Poliglecaprone 25\nSize: USP 3-0\nLength: 70 cm\nNeedle: 3/8 circle, 24 mm, reverse cutting\nPack: 12 foils per box",
         suture_profile_details="Type: Synthetic, monofilament, absorbable\nNeedle curvature: 3/8 circle\nColour: Undyed"),
    dict(product_name="Safil 1 Braided Absorbable Suture", company_name="B. Braun", main_category="Surgical Sutures",
         sub_category="Absorbable Sutures", is_company_authenticated=True, mrp_price=5260, supply_price=3850, tax_percentage=12,
         image_url_1="/images/suture-2.jpg", image_url_2="/images/suture-3.jpg",
         brief_info="Coated braided polyglycolic acid suture for abdominal and muscle closure. Box of 12, 90 cm, 1/2 circle 40 mm needle.",
         full_specifications="Material: Polyglycolic acid, coated\nSize: USP 1\nLength: 90 cm\nNeedle: 1/2 circle, 40 mm, round body\nPack: 12 foils per box",
         suture_profile_details="Type: Synthetic, braided, absorbable\nNeedle curvature: 1/2 circle\nColour: Violet",
         comparison_specs_json=SUTURE_COMPARE),
    dict(product_name="Premilene 2-0 Polypropylene Suture", company_name="B. Braun", main_category="Surgical Sutures",
         sub_category="Non-Absorbable Sutures", is_company_authenticated=False, mrp_price=4890, supply_price=3550, tax_percentage=12,
         image_url_1="/images/suture-1.jpg",
         brief_info="Monofilament polypropylene suture with high tensile strength for hernia repair and vascular use. Box of 12, 75 cm.",
         full_specifications="Material: Polypropylene\nSize: USP 2-0\nLength: 75 cm\nNeedle: 1/2 circle, 30 mm, round body\nPack: 12 foils per box",
         suture_profile_details="Type: Synthetic, monofilament, non-absorbable\nNeedle curvature: 1/2 circle\nColour: Blue"),
    dict(product_name="Metzenbaum Dissecting Scissors 180 mm", company_name="Aesculap", main_category="Surgical Instruments",
         sub_category="Surgical Scissors", is_company_authenticated=True, mrp_price=8450, supply_price=6200, tax_percentage=12,
         image_url_1="/images/instrument-1.jpg", image_url_2="/images/instrument-2.jpg",
         brief_info="Curved, blunt/blunt stainless steel scissors for fine tissue dissection. Reusable, autoclavable.",
         full_specifications="Length: 180 mm\nPattern: Curved, blunt/blunt\nMaterial: Surgical stainless steel\nReusable: Yes, autoclavable"),
    dict(product_name="Mayo-Hegar Needle Holder 160 mm", company_name="Aesculap", main_category="Surgical Instruments",
         sub_category="Needle Holders", is_company_authenticated=True, mrp_price=7680, supply_price=5600, tax_percentage=12,
         image_url_1="/images/instrument-3.jpg", image_url_2="/images/instrument-1.jpg",
         brief_info="Tungsten-carbide insert needle holder for secure grip on 2-0 to 5-0 suture needles. Gold-ring handles.",
         full_specifications="Length: 160 mm\nJaw: Tungsten carbide insert, cross-serrated\nSuitable needles: 2-0 to 5-0\nReusable: Yes, autoclavable"),
    dict(product_name="3.5 mm Cortex Screw, Self-Tapping (Pack of 10)", company_name="Synthes", main_category="Implants",
         sub_category="Bone Screws", is_company_authenticated=True, mrp_price=9900, supply_price=7400, tax_percentage=12,
         image_url_1="/images/implant-1.jpg", image_url_2="/images/implant-2.jpg",
         brief_info="Stainless steel self-tapping cortex screws for small fragment fixation. Pack of 10, assorted lengths on request.",
         full_specifications="Diameter: 3.5 mm\nType: Cortex, self-tapping\nMaterial: 316L stainless steel\nDrive: Hexagonal 2.5 mm\nPack: 10 screws"),
    dict(product_name="LCP Locking Compression Plate 4.5 mm, 8 Hole", company_name="Synthes", main_category="Implants",
         sub_category="Bone Plates", is_company_authenticated=False, mrp_price=18500, supply_price=13900, tax_percentage=12,
         image_url_1="/images/implant-2.jpg", image_url_2="/images/implant-1.jpg",
         brief_info="Broad locking compression plate with combi-holes for long bone fracture fixation. 8 holes, titanium.",
         full_specifications="Screw size: 4.5 / 5.0 mm\nHoles: 8 combi-holes\nMaterial: Titanium alloy\nLength: Approx. 152 mm"),
]


async def seed_admin() -> None:
    """Default admin from .env (ADMIN_EMAIL / ADMIN_PASSWORD). Keeps the password in sync with .env."""
    doc = await db.users.find_one({"email": ADMIN_EMAIL})
    if not doc:
        admin = User(full_name="Med-Edge Admin", clinic_or_firm_name="Med-Edge", email=ADMIN_EMAIL,
                     password_hash=hash_password(ADMIN_PASSWORD), role="admin", kyc_status="verified")
        await db.users.insert_one(admin.to_mongo())
    elif doc.get("role") != "admin" or not verify_password(ADMIN_PASSWORD, doc.get("password_hash", "")):
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {
            "role": "admin", "kyc_status": "verified", "password_hash": hash_password(ADMIN_PASSWORD)}})


async def seed_database() -> None:
    await get_settings()  # creates default settings document if missing
    await seed_admin()
    if await db.products.count_documents({}) == 0:
        await db.products.insert_many([Product(**p).to_mongo() for p in SAMPLE_PRODUCTS])
