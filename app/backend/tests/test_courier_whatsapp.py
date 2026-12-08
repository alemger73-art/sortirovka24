import httpx
import pytest

from services import courier_whatsapp as cw


def test_only_kazakh_mobiles_get_a_message():
    assert cw.wa_number("+7 747 305 33 28") == "77473053328"
    assert cw.wa_number("87473053328") == "77473053328"
    assert cw.wa_number("7473053328") == "77473053328"
    assert cw.wa_number("+7 7212 41 00 00") is None   # a city line has no WhatsApp
    assert cw.wa_number("") is None


@pytest.fixture
def cloud(monkeypatch):
    sent = []
    monkeypatch.setattr(cw, "external_side_effects_allowed", lambda: True)
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "t")
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "439683222570139")
    cw._sent.clear()

    real = httpx.AsyncClient

    def reply(status=200):
        def handler(request):
            sent.append(request)
            return httpx.Response(status, json={} if status == 200 else {"error": {"code": 131026}})
        monkeypatch.setattr(cw.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    reply()
    return sent, reply


async def test_the_client_gets_the_template_once(cloud):
    sent, _ = cloud
    assert await cw.courier_arrived("+77473053328", 1155) is True
    assert await cw.courier_arrived("+77473053328", 1155) is False   # pressed twice — one message
    assert len(sent) == 1
    body = sent[0].read().decode()
    assert '"to":"77473053328"' in body.replace(" ", "") and cw.TEMPLATE in body and "1155" in body


async def test_a_refused_message_tells_the_courier_to_call(cloud):
    sent, reply = cloud
    reply(400)
    with pytest.raises(cw.NotSent, match="позвоните"):
        await cw.courier_arrived("+77473053328", 1156)
    assert 1156 not in cw._sent   # pressing again tries again
