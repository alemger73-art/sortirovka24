import unittest

from pydantic import ValidationError
from services.ai_studio import CATALOG, DraftInput, catalogue, validate_draft


class AIStudioTests(unittest.TestCase):
    def test_catalog_is_preview_only(self):
        result = catalogue()
        self.assertFalse(result["payments_enabled"])
        self.assertFalse(result["generation_enabled"])
        self.assertEqual(result["currency"], "KZT")
        self.assertEqual(len(result["services"]), 7)

    def test_quote_prices_come_from_server(self):
        data = DraftInput(service_id="photoshoot", style_id="luxury",
                          reference_present=True, reference_consent=True)
        self.assertEqual(validate_draft(data).price_kzt, 490)

    def test_missing_reference(self):
        data = DraftInput(service_id="animate", style_id="natural")
        with self.assertRaisesRegex(ValueError, "reference_required"):
            validate_draft(data)

    def test_reference_consent(self):
        data = DraftInput(service_id="retouch", style_id="natural", reference_present=True)
        with self.assertRaisesRegex(ValueError, "reference_consent_required"):
            validate_draft(data)

    def test_unknown_service_or_style(self):
        for service, style, error in [("fake", "studio", "unknown_service"),
                                      ("image", "fake", "unknown_style")]:
            with self.assertRaisesRegex(ValueError, error):
                validate_draft(DraftInput(service_id=service, style_id=style, description="test"))

    def test_required_description(self):
        with self.assertRaisesRegex(ValueError, "description_required"):
            validate_draft(DraftInput(service_id="greeting", style_id="birthday", description=" "))

    def test_description_length(self):
        with self.assertRaises(ValidationError):
            DraftInput(service_id="image", style_id="studio", description="x" * 1201)

    def test_catalog_pricing_and_styles(self):
        for item in CATALOG.values():
            self.assertGreater(item.price_kzt, 0)
            self.assertTrue(item.styles)
            self.assertIn(item.media, ("image", "video"))


if __name__ == "__main__":
    unittest.main()
