"""Profile picture: step 1 of activation (step 2 is payment). Every image upload is capped at 3 MB."""
from pathlib import Path

from app.config import settings

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
JPG = b"\xff\xd8\xff" + b"0" * 32
MB = 1024 * 1024


def put(client, who, data, name="me.png"):
    return client.put("/me/avatar", headers=who.headers, files={"file": (name, data)})


def folder():
    return Path(settings.upload_dir, "avatars")


async def test_upload_sets_avatar_and_replaces_old(client, factory):
    a = await factory.candidate("pic", avatar=False)
    assert (await client.get("/me", headers=a.headers)).json()["avatar_url"] is None
    r = await put(client, a, PNG)
    assert r.status_code == 200
    first = r.json()["avatar_url"]
    assert first.startswith("http://frontend.test/files/avatars/") and first.endswith(".png")
    r = await put(client, a, JPG, "x.exe")  # the type comes from the bytes, not the name
    assert r.json()["avatar_url"].endswith(".jpg") and r.json()["avatar_url"] != first
    assert len(list(folder().glob("*"))) == 1  # the old file is gone


async def test_limit_is_3mb_and_type_is_checked(client, factory):
    a = await factory.candidate("big", avatar=False)
    assert (await put(client, a, PNG + b"0" * (3 * MB))).status_code == 413
    assert (await put(client, a, PNG + b"0" * (2 * MB))).status_code == 200
    for bad in (b"<svg/>", b"", b"GIF89a....", b"MZ..."):
        assert (await put(client, a, bad)).status_code == 422


async def test_avatar_needs_login(client):
    assert (await client.put("/me/avatar", files={"file": ("a.png", PNG)})).status_code == 401


async def test_payment_needs_avatar_first(client, factory, gateway):
    a = await factory.candidate("nopic", avatar=False)
    r = await client.post("/payments/orders", headers=a.headers)
    assert r.status_code == 403 and "profile picture" in r.json()["detail"]
    await put(client, a, PNG)
    assert (await client.post("/payments/orders", headers=a.headers)).status_code == 200
