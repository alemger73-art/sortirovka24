import os
import unittest
from unittest.mock import patch

import httpx

from services.ai_studio import DraftInput
from services.ai_studio_providers import (
    KLING_IMAGE, KLING_TEXT, LIP_SYNC, SEEDREAM_EDIT, build_fal_request,
    create_greeting_voice, read_fal, submit_fal, ProviderRequest,
)

HOSTS = frozenset({"media.example.test"})
PHOTO = "https://media.example.test/a.jpg"


class ProviderPlans(unittest.TestCase):
    def test_photo_is_one_safe_output(self):
        data = DraftInput(service_id="photoshoot", style_id="luxury",
                          reference_present=True, reference_consent=True)
        job = build_fal_request(data, image_url=PHOTO, allowed_media_hosts=HOSTS)
        self.assertEqual(job.endpoint, SEEDREAM_EDIT)
        self.assertEqual(job.payload["num_images"], 1)
        self.assertTrue(job.payload["enable_safety_checker"])

    def test_video_length_is_server_controlled(self):
        data = DraftInput(service_id="animate", style_id="natural",
                          reference_present=True, reference_consent=True)
        job = build_fal_request(data, image_url=PHOTO, allowed_media_hosts=HOSTS)
        self.assertEqual(job.endpoint, KLING_IMAGE)
        self.assertEqual(job.payload["duration"], 5)

    def test_ad_without_reference(self):
        job = build_fal_request(DraftInput(service_id="ad", style_id="cinema", description="A cup of tea"))
        self.assertEqual(job.endpoint, KLING_TEXT)
        self.assertEqual(job.payload["duration"], 10)

    def test_input_url_is_not_arbitrary(self):
        data = DraftInput(service_id="retouch", style_id="clean",
                          reference_present=True, reference_consent=True)
        with self.assertRaisesRegex(ValueError, "unapproved_media_url"):
            build_fal_request(data, image_url="https://evil.test/a.jpg", allowed_media_hosts=HOSTS)

    def test_greeting_requires_short_measured_audio(self):
        data = DraftInput(service_id="greeting", style_id="birthday", description="Happy birthday")
        with self.assertRaisesRegex(ValueError, "greeting_media_or_duration_invalid"):
            build_fal_request(data, image_url=PHOTO, audio_url="https://media.example.test/a.mp3",
                              audio_seconds=15, allowed_media_hosts=HOSTS)
        result = build_fal_request(data, image_url=PHOTO, audio_url="https://media.example.test/a.mp3",
                                   audio_seconds=8, allowed_media_hosts=HOSTS)
        self.assertEqual(result.endpoint, LIP_SYNC)


class ProviderNetwork(unittest.IsolatedAsyncioTestCase):
    async def test_preview_cannot_spend(self):
        def no_request(request):
            self.fail("No request may be made in preview")
        async with httpx.AsyncClient(transport=httpx.MockTransport(no_request)) as client:
            with patch.dict(os.environ, {"AI_STUDIO_LIVE_ENABLED": "0", "FAL_KEY": "fake"}):
                with self.assertRaisesRegex(RuntimeError, "studio_live_disabled"):
                    await submit_fal(ProviderRequest(KLING_TEXT, {}), client=client)
                with self.assertRaisesRegex(RuntimeError, "studio_live_disabled"):
                    await create_greeting_voice("hello", "voice", client=client)

    async def test_fal_queue_contract_and_key_destination(self):
        def respond(request):
            self.assertEqual(request.url.host, "queue.fal.run")
            self.assertEqual(request.headers["Authorization"], "Key test")
            return httpx.Response(200, json={
                "request_id": "q1",
                "status_url": "https://queue.fal.run/kling/v4/requests/q1/status",
                "response_url": "https://queue.fal.run/kling/v4/requests/q1",
            })
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            with patch.dict(os.environ, {"AI_STUDIO_LIVE_ENABLED": "1", "FAL_KEY": "test",
                                         "EXTERNAL_SIDE_EFFECTS": "enabled"}):
                result = await submit_fal(ProviderRequest(KLING_TEXT, {}), client=client)
                self.assertEqual(result["request_id"], "q1")
                with self.assertRaisesRegex(ValueError, "invalid_queue_url"):
                    await read_fal("https://evil.test/stolen", client=client)
