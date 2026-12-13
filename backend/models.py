# Pydantic models for all MongoDB documents and request bodies.
from datetime import datetime, timezone
from typing import Annotated, Literal, Optional

from bson import ObjectId
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator, model_validator

from media_store import is_safe_media_url
from product_rules import normalize_availability
from territory import normalize_whatsapp, parse_prefixes

PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class BaseDocument(BaseModel):
    """Maps Mongo `_id` to `id`."""
    model_config = ConfigDict(populate_by_name=True, extra="ignore")
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        return cls.model_validate(doc)

    def to_mongo(self) -> dict:
        return self.model_dump(exclude={"id"})


# ---------------- Products ----------------
class ProductFields(BaseModel):
    """Editable product fields (used by admin form and CSV upload)."""
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    product_name: str = Field(min_length=1, max_length=300)
    company_name: str = Field(min_length=1, max_length=150)
    main_category: str = Field(min_length=1, max_length=150)
    sub_category: str = Field(min_length=1, max_length=150)
    is_company_authenticated: bool = False
    availability: Literal["available", "on_order", "not_available"] = "available"
    mrp_price: float = Field(default=0, ge=0)
    supply_price: float = Field(default=0, ge=0)
    tax_percentage: float = Field(default=12, ge=0, le=100)
    image_url_1: str = Field(default="", max_length=1000)
    image_url_2: str = Field(default="", max_length=1000)
    image_url_3: str = Field(default="", max_length=1000)
    image_url_4: str = Field(default="", max_length=1000)
    brief_info: str = Field(default="", max_length=1000)
    full_specifications: str = Field(default="", max_length=20000)
    presentation_slide_url: str = Field(default="", max_length=1000)
    video_presentation_url: str = Field(default="", max_length=1000)
    podcast_audio_url: str = Field(default="", max_length=1000)
    comparison_specs_json: str = Field(default="", max_length=20000)
    suture_profile_details: str = Field(default="", max_length=10000)
    supplier_contact_details: str = Field(default="", max_length=2000)

    @field_validator("availability", mode="before")
    @classmethod
    def _availability(cls, v):
        return normalize_availability(v)


class Product(ProductFields, BaseDocument):
    company_id: str = ""  # the company this product belongs to (set from company_name; "" = not linked yet)
    listing_status: str = "published"
  # only "published" products are shown to buyers (old products count as published)
    review_note: str = ""  # why the admin rejected a company's product
    updated_at: str = ""
    created_at: str = Field(default_factory=now_iso)


def net_price(p: Product) -> float:
    """Supply price + GST = net landing price (used for order value)."""
    return round(p.supply_price * (1 + p.tax_percentage / 100), 2)


# Hidden from visitors / free users: dual pricing + Pro learning content
INTERNAL_FIELDS = {"company_id", "listing_status", "review_note", "updated_at"}  # never sent to buyers
PUBLIC_HIDDEN_FIELDS = {"supply_price"} | INTERNAL_FIELDS
PRO_ONLY_FIELDS = {
    "supply_price", "image_url_2", "image_url_3", "image_url_4", "presentation_slide_url",
    "video_presentation_url", "podcast_audio_url", "comparison_specs_json",
    "suture_profile_details", "supplier_contact_details",
}


def product_public(p: Product) -> dict:
    return p.model_dump(exclude=PUBLIC_HIDDEN_FIELDS)


# ---------------- Site settings ----------------
class SiteSettingsFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    whatsapp_order_number: str = Field(min_length=6, max_length=20, pattern=r"^\+?[0-9 ]+$")
    shop_phone_number: str = Field(min_length=6, max_length=20, pattern=r"^\+?[0-9 ]+$")
    hero_bg_image_url: str = Field(default="", max_length=1000, pattern=r"^($|/|https?://)")
    active_scheme_title: str = Field(default="Annual Volume Partner Scheme", max_length=150)
    target_volume_amount: float = Field(default=500000, ge=0)
    target_order_sequence_count: int = Field(default=10, ge=0)
    monthly_price: float = Field(default=499, ge=0)
    annual_price: float = Field(default=2999, ge=0)
    monthly_enabled: bool = True
    annual_enabled: bool = True
    lead_response_hours: int = Field(default=6, ge=1, le=168)  # distributor must respond within this many hours
    # Sales point shown by the "Find Sales Point" button and on the Contact page
    sales_point_name: str = Field(default="Med-Edge Sales Point", max_length=120)
    sales_point_address: str = Field(default="Khairat Ahmed Road, Near Mazar, Murarpur, Gaya, Bihar", max_length=400)
    sales_point_directions_url: str = Field(default="https://www.google.com/maps/search/?api=1&query=Khairat+Ahmed+Road+Murarpur+Gaya+Bihar", max_length=1000,
                                            pattern=r"^($|https://[^\s\"'<>]+)$")
    # Google Maps address for the map on the Contact page. Paste the src= link from Google Maps > Share > Embed a map.
    map_embed_url: str = Field(default="https://maps.google.com/maps?q=Khairat+Ahmed+Road,+Murarpur,+Gaya,+Bihar&output=embed", max_length=1500,
                               pattern=r"^($|https://(www\.)?google\.com/maps(/embed)?\?[^\s\"'<>]+|https://maps\.google\.com/maps\?[^\s\"'<>]+)$")
    sales_point_image_url: str = Field(default="", max_length=1000, pattern=r"^($|/|https?://)")


class SiteSettings(SiteSettingsFields, BaseDocument):
    key: str = "main"


class SiteSettingsUpdate(BaseModel):
    """Partial update: only the fields sent are changed (validated via SiteSettingsFields)."""
    model_config = ConfigDict(extra="ignore")
    whatsapp_order_number: Optional[str] = None
    shop_phone_number: Optional[str] = None
    hero_bg_image_url: Optional[str] = None
    active_scheme_title: Optional[str] = None
    target_volume_amount: Optional[float] = None
    target_order_sequence_count: Optional[int] = None
    monthly_price: Optional[float] = None
    annual_price: Optional[float] = None
    monthly_enabled: Optional[bool] = None
    annual_enabled: Optional[bool] = None
    lead_response_hours: Optional[int] = None
    sales_point_name: Optional[str] = None
    sales_point_address: Optional[str] = None
    sales_point_directions_url: Optional[str] = None
    map_embed_url: Optional[str] = None
    sales_point_image_url: Optional[str] = None


# ---------------- Users ----------------
Role = Literal["free_user", "pro_user", "admin", "distributor", "company", "rep"]
AccountStatus = Literal["active", "suspended"]
ListingStatus = Literal["draft", "pending_review", "published", "rejected"]
KycStatus = Literal["pending", "verified", "rejected"]


class User(BaseDocument):
    full_name: str
    clinic_or_firm_name: str = ""
    email: str
    phone: str = ""
    phone10: str = ""        # normalised 10-digit Indian mobile used for SMS OTP login
    password_hash: str = ""  # staff (admin / company / distributor / rep) only; buyers are passwordless
    google_sub: str = ""
    role: Role = "free_user"
    kyc_status: KycStatus = "pending"
    drug_license_url: str = ""
    gst_doc_url: str = ""
    ima_reg_url: str = ""
    admin_remarks: str = ""
    # single-proof KYC submitted from /account (POST /api/me/kyc-single)
    kyc_proof_type: str = ""
    kyc_proof_label: str = ""
    kyc_registration_number: str = ""
    kyc_institution_name: str = ""
    kyc_submitted_at: Optional[str] = None
    # editable dispatch address
    address: str = ""
    city: str = ""
    pin_code: str = ""
    pro_plan: str = ""
    pro_expires_at: Optional[str] = None
    distributor_id: str = ""  # set only for role == "distributor": the distributor this login belongs to
    company_id: str = ""      # set for role == "company" and role == "rep": the company this login belongs to
    rep_id: str = ""          # set only for role == "rep": the representative this login belongs to
    status: AccountStatus = "active"  # suspended accounts cannot log in or use any token
    created_at: str = Field(default_factory=now_iso)


class GoogleIn(BaseModel):
    credential: str = Field(min_length=20, max_length=4000)  # Google ID token (JWT)


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


# ---------------- Orders ledger ----------------
class OrderItemIn(BaseModel):
    product_id: str = Field(min_length=1, max_length=40)
    quantity: int = Field(ge=1, le=99999)


class OrderIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    buyer_name: str = Field(min_length=1, max_length=80)
    clinic_or_firm_name: str = Field(min_length=1, max_length=120)
    city: str = Field(min_length=1, max_length=60)
    phone: str = Field(min_length=10, max_length=16)
    delivery_pin_code: str = Field(pattern=r"^[1-9][0-9]{5}$")
    notes: str = Field(default="", max_length=500)
    items: list[OrderItemIn] = Field(min_length=1, max_length=200)


# ---------------- Distributors (one exclusive distributor per PIN territory) ----------------
class DistributorFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    name: str = Field(min_length=2, max_length=120)
    whatsapp_number: str = Field(min_length=6, max_length=20)
    contact_person: str = Field(default="", max_length=80)
    email: str = Field(default="", max_length=200)
    drug_license_no: str = Field(default="", max_length=60)
    gst_no: str = Field(default="", max_length=20)
    territories: list[str] = Field(default_factory=list, max_length=500)
    status: Literal["active", "inactive"] = "active"
    notes: str = Field(default="", max_length=500)

    @field_validator("whatsapp_number")
    @classmethod
    def _whatsapp(cls, v: str) -> str:
        return normalize_whatsapp(v)

    @field_validator("territories", mode="before")
    @classmethod
    def _territories(cls, v):
        return parse_prefixes(v)


class Distributor(DistributorFields, BaseDocument):
    created_at: str = Field(default_factory=now_iso)


LeadStatus = Literal["new", "contacted", "quoted", "won", "lost"]


class LeadStatusIn(BaseModel):
    """What a distributor may set. 'new' is only the starting state."""
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    status: Literal["contacted", "quoted", "won", "lost"]
    note: str = Field(default="", max_length=300)


class DistributorLoginIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    email: str = Field(min_length=5, max_length=200)
    password: Optional[str] = Field(default=None, min_length=8, max_length=100)


def history_event(by: str, event: str, detail: str = "") -> dict:
    """One line of a lead's audit trail (kept on the order, newest last)."""
    return {"at": now_iso(), "by": by, "event": event, "detail": detail}


class AssignDistributorIn(BaseModel):
    distributor_id: str = Field(min_length=1, max_length=40)


class Order(BaseDocument):
    order_reference_no: str
    user_id: Optional[str] = None
    buyer_name: str
    clinic_or_firm_name: str
    city: str
    phone: str
    delivery_pin_code: str = ""
    # routed = a distributor owns the PIN; unassigned = no distributor yet (admin follows up);
    # legacy = placed before PIN routing existed
    routing_status: Literal["routed", "unassigned", "legacy"] = "legacy"
    distributor_id: Optional[str] = None
    distributor_name: str = ""
    # Lead tracking: what the distributor did with the order (new -> contacted -> quoted -> won / lost)
    lead_status: LeadStatus = "new"
    lead_note: str = ""
    routed_at: Optional[str] = None          # when it reached the distributor (used for response deadlines)
    first_response_at: Optional[str] = None  # first time the distributor moved it off "new"
    lead_history: list[dict] = Field(default_factory=list)
    reminder_count: int = 0                   # reminders the admin sent to the distributor for this lead
    last_reminder_at: Optional[str] = None
    notes: str = ""
    items_json: list[dict]
    total_quantity: int
    total_amount: float
    approval_status: Literal["pending_approval", "approved", "rejected"] = "pending_approval"
    admin_note: str = ""
    company_id: str = ""  # set when the buyer asked a company's authorised distributor from the product page
    source: str = ""      # "" = normal cart order, "company_request" = "Request via distributor"
    created_at: str = Field(default_factory=now_iso)
    approved_at: Optional[str] = None


class OrderDecisionIn(BaseModel):
    admin_note: str = Field(default="", max_length=500)


# ---------------- Sample requisitions ----------------
class SampleIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    product_id: str = Field(min_length=1, max_length=40)
    hospital_name: str = Field(min_length=1, max_length=120)
    buyer_name: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=10, max_length=16)
    required_qty: int = Field(ge=1, le=1000)
    remarks: str = Field(default="", max_length=500)


class SampleRequisition(BaseDocument):
    user_id: str
    product_id: str
    product_name: str = ""
    hospital_name: str
    buyer_name: str
    phone: str
    required_qty: int
    remarks: str = ""
    status: Literal["pending", "dispatched"] = "pending"
    created_at: str = Field(default_factory=now_iso)


class SampleStatusIn(BaseModel):
    status: Literal["pending", "dispatched"]


class KycDecisionIn(BaseModel):
    kyc_status: Literal["verified", "rejected"]
    admin_remarks: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def remarks_for_rejection(self):
        if self.kyc_status == "rejected" and not self.admin_remarks.strip():
            raise ValueError("Please add remarks so the buyer knows what to fix")
        return self


# ---------------- Payments ----------------
class CreatePaymentIn(BaseModel):
    plan: Literal["monthly", "annual"]


class VerifyPaymentIn(BaseModel):
    razorpay_order_id: str = Field(min_length=1, max_length=100)
    razorpay_payment_id: str = Field(min_length=1, max_length=100)
    razorpay_signature: str = Field(min_length=1, max_length=300)


# ---------------- Companies and representatives (managed by the admin) ----------------
_PHONE = r"^[0-9+ \-]*$"
_EMAIL = r"^($|[^@\s]+@[^@\s]+\.[^@\s]+)$"


class CompanyFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    name: str = Field(min_length=2, max_length=150)
    contact_person: str = Field(default="", max_length=80)
    email: str = Field(default="", max_length=200, pattern=_EMAIL)
    phone: str = Field(default="", max_length=20, pattern=_PHONE)
    whatsapp: str = Field(default="", max_length=20, pattern=_PHONE)
    website: str = Field(default="", max_length=200, pattern=r"^($|https?://)")
    address: str = Field(default="", max_length=300)
    notes: str = Field(default="", max_length=500)
    status: AccountStatus = "active"


class Company(CompanyFields, BaseDocument):
    slug: str = ""
    name_key: str = ""                                   # lower-case single-spaced name, unique
    features: dict[str, bool] = Field(default_factory=dict)  # admin switches; missing = default
    created_at: str = Field(default_factory=now_iso)


class RepFields(BaseModel):
    """A company's representative. Territories are PIN prefixes, unique inside the company only."""
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    company_id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=2, max_length=80)
    designation: str = Field(default="Representative", max_length=80)
    region: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=20, pattern=_PHONE)
    whatsapp: str = Field(default="", max_length=20, pattern=_PHONE)
    email: str = Field(default="", max_length=200, pattern=_EMAIL)
    photo_url: str = Field(default="", max_length=1000, pattern=r"^($|/|https?://)")
    territories: list[str] = Field(default_factory=list, max_length=500)
    status: AccountStatus = "active"

    @field_validator("territories", mode="before")
    @classmethod
    def _territories(cls, v):
        return parse_prefixes(v)


class Rep(RepFields, BaseDocument):
    features: dict[str, bool] = Field(default_factory=dict)
    created_at: str = Field(default_factory=now_iso)


class AccountLoginIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    email: str = Field(min_length=5, max_length=200)
    password: Optional[str] = Field(default=None, min_length=8, max_length=100)


class AccountStatusIn(BaseModel):
    status: AccountStatus


class FeaturesIn(BaseModel):
    features: dict[str, bool]


# ---------------- Company panel inputs ----------------
_MEDIA_URL_FIELDS = ("image_url_1", "image_url_2", "image_url_3", "image_url_4",
                     "presentation_slide_url", "video_presentation_url", "podcast_audio_url")


class CompanyProductIn(ProductFields):
    """What a company may send for its own product. The company name and the verified badge are never taken from it."""
    company_name: str = Field(default="", max_length=150)  # ignored: always the company's own name
    submit: bool = True  # True = send for review (or publish, if the admin allowed it); False = save as a draft

    @field_validator(*_MEDIA_URL_FIELDS)
    @classmethod
    def _safe_links(cls, v: str) -> str:
        if not is_safe_media_url(v):
            raise ValueError("Use a link starting with https:// or a file uploaded here")
        return v


class CompanyRepIn(RepFields):
    company_id: str = Field(default="", max_length=40)  # ignored: always the company's own id


class ReviewDecisionIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    decision: Literal["approve", "reject"]
    note: str = Field(default="", max_length=500)


class ViewAsIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    kind: Literal["company", "distributor", "rep"]
    id: str = Field(min_length=1, max_length=40)


# ---------------- Distributor authorisations and buyer enquiries (Drop 3) ----------------
class AuthorisationFields(BaseModel):
    """A company authorises one distributor for some PIN prefixes. A prefix has one authorised distributor per company."""
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    company_id: str = Field(min_length=1, max_length=40)
    distributor_id: str = Field(min_length=1, max_length=40)
    territories: list[str] = Field(default_factory=list, max_length=500)
    status: AccountStatus = "active"

    @field_validator("territories", mode="before")
    @classmethod
    def _territories(cls, v):
        return parse_prefixes(v)


class Authorisation(AuthorisationFields, BaseDocument):
    created_at: str = Field(default_factory=now_iso)


class ContactRepIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    pin: str = Field(pattern=r"^[1-9][0-9]{5}$")
    city: str = Field(default="", max_length=60)
    message: str = Field(default="", max_length=300)


class RequestDistributorIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    pin: str = Field(pattern=r"^[1-9][0-9]{5}$")
    quantity: int = Field(ge=1, le=1000)
    city: str = Field(default="", max_length=60)
    notes: str = Field(default="", max_length=300)
