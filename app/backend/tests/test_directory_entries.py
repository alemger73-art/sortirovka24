import pytest
from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from models.directory_entries import Directory_entries
from models.module_settings import ModuleSettings
from routers.directory_entries import router, get_db, require_panel_admin, directory_admin

@pytest.mark.asyncio
async def test_directory_drafts_validation_and_public_roundtrip():
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        for table in [Directory_entries.__table__, ModuleSettings.__table__]:
            await conn.run_sync(table.create)
    async with AsyncSession(engine) as session:
        session.add(Directory_entries(entry_name=None, category='Legacy', phone='1414'))
        await session.commit()
    app = FastAPI(); app.include_router(router)
    async def db():
        async with AsyncSession(engine) as session: yield session
    app.dependency_overrides[get_db] = db
    base = '/api/v1/entities/directory_entries'
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        assert (await client.post(base, json={'entry_name':'Test', 'category':'Other'})).status_code == 401
        app.dependency_overrides[require_panel_admin] = lambda: {'role':'admin','username':'test'}
        assert (await client.post(base, json={'entry_name':'Test','category':'Other','website':'javascript:alert(1)'})).status_code == 422
        assert (await client.post(base, json={'entry_name':'Test','category':'Other','is_published':True})).status_code == 422
        created = await client.post(base, json={'entry_name':'Test','category':'Other','phone':'+7 (7212) 11-22-33','is_published':False})
        assert created.status_code == 201, created.text
        identifier = created.json()['id']
        assert (await client.get(base)).json()['total'] == 0
        assert (await client.get(base+'/all')).json()['total'] == 0
        assert (await client.get(f'{base}/{identifier}')).status_code == 404
        app.dependency_overrides[directory_admin] = lambda: True
        assert (await client.get(base)).json()['total'] == 2
        patch = {'is_published':True,'source_url':'https://example.org/contact','verified_at':'2026-09-12','opening_hours':'Weekdays','map_url':'https://example.org/map','whatsapp':'+77011112233'}
        result = await client.put(f'{base}/{identifier}', json=patch)
        assert result.status_code == 200, result.text
        app.dependency_overrides[directory_admin] = lambda: False
        assert (await client.get(base)).json()['items'][0]['opening_hours'] == 'Weekdays'
        assert (await client.get(f'{base}/{identifier}')).json()['source_url'] == patch['source_url']
        assert (await client.put(f'{base}/{identifier}', json={'source_url':''})).status_code == 422
        assert (await client.put(f'{base}/{identifier}', json={'verified_at':'2099-01-01'})).status_code == 422
        assert (await client.put(f'{base}/{identifier}', json={'is_published':False})).status_code == 200
        assert (await client.get(base)).json()['total'] == 0
    await engine.dispose()


@pytest.mark.asyncio
async def test_directory_map_point_and_osm_drafts(monkeypatch):
    from services import directory_osm_import as osm
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        for table in [Directory_entries.__table__, ModuleSettings.__table__]:
            await conn.run_sync(table.create)
    app = FastAPI(); app.include_router(router)
    async def db():
        async with AsyncSession(engine) as session: yield session
    app.dependency_overrides[get_db] = db
    base = '/api/v1/entities/directory_entries'
    elements = [
        {'type': 'node', 'id': 1, 'lat': 49.97, 'lon': 73.21, 'tags': {'shop': 'supermarket', 'name': 'Магазин у дома', 'addr:street': 'Серова', 'addr:housenumber': '78', 'phone': '+7 7212 11-22-33; 8 700 000 00 00', 'opening_hours': 'Mo-Su 09:00-22:00', 'website': 'http://plain.example'}},
        {'type': 'way', 'id': 2, 'center': {'lat': 49.98, 'lon': 73.22}, 'tags': {'amenity': 'atm', 'operator': 'Kaspi'}},
        {'type': 'node', 'id': 3, 'lat': 49.97, 'lon': 73.21, 'tags': {'shop': 'clothes'}},
        {'type': 'node', 'id': 4, 'lat': 49.97, 'lon': 73.21, 'tags': {'amenity': 'bench', 'name': 'Скамейка'}},
    ]
    async def fake_fetch(): return elements
    monkeypatch.setattr(osm, 'fetch_elements', fake_fetch)
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        assert (await client.post(base + '/import-osm')).status_code == 401
        app.dependency_overrides[require_panel_admin] = lambda: {'role': 'admin', 'username': 'test'}
        assert (await client.post(base + '/import-osm')).json() == {'added': 2, 'skipped': 2}
        assert (await client.post(base + '/import-osm')).json() == {'added': 0, 'skipped': 4}
        assert (await client.get(base)).json()['total'] == 0  # drafts stay hidden from residents
        app.dependency_overrides[directory_admin] = lambda: True
        rows = {row['entry_name']: row for row in (await client.get(base)).json()['items']}
        shop = rows['Магазин у дома']
        assert (shop['category'], shop['address'], shop['phone'], shop['website']) == ('Продукты', 'Серова, 78', '+7 7212 11-22-33', None)
        assert (shop['latitude'], shop['longitude'], shop['source_url']) == (49.97, 73.21, 'https://www.openstreetmap.org/node/1')
        atm = rows['Банкомат Kaspi']
        # A point on the map is enough to publish a place without a phone; coordinates are range-checked.
        assert (await client.put(f"{base}/{atm['id']}", json={'latitude': 120})).status_code == 422
        published = await client.put(f"{base}/{atm['id']}", json={'is_published': True, 'verified_at': '2026-11-29'})
        assert published.status_code == 200, published.text
        app.dependency_overrides[directory_admin] = lambda: False
        assert [row['entry_name'] for row in (await client.get(base)).json()['items']] == ['Банкомат Kaspi']
    await engine.dispose()


@pytest.mark.asyncio
async def test_public_suggestion_becomes_a_hidden_draft(monkeypatch):
    import routers.directory_entries as module
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        for table in [Directory_entries.__table__, ModuleSettings.__table__]:
            await conn.run_sync(table.create)
    app = FastAPI(); app.include_router(router)
    async def db():
        async with AsyncSession(engine) as session: yield session
    app.dependency_overrides[get_db] = db
    notified = []
    async def fake_notify(data): notified.append(data); raise RuntimeError('telegram down')
    monkeypatch.setattr(module, 'notify_new_directory_suggestion', fake_notify)
    monkeypatch.setattr(module, 'check_ip_rate_limit', lambda *args, **kwargs: None)
    base = '/api/v1/entities/directory_entries'
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        assert (await client.post(base + '/suggest', json={'entry_name': 'Пекарня', 'category': 'Продукты'})).status_code == 422
        assert (await client.post(base + '/suggest', json={'entry_name': ' ', 'category': 'Продукты', 'phone': '+77011112233'})).status_code == 422
        # A visitor cannot publish or mark a card as verified through the form.
        sent = await client.post(base + '/suggest', json={'entry_name': 'Пекарня', 'category': 'Продукты', 'phone': '+77011112233', 'latitude': 49.97, 'longitude': 73.21, 'is_owner': True, 'is_published': True, 'verified_at': '2026-11-01', 'source_url': 'https://example.org'})
        assert sent.status_code == 201 and sent.json() == {'success': True}
        assert notified and notified[0]['suggested_by'] == 'owner'
        assert (await client.get(base)).json()['total'] == 0
        app.dependency_overrides[directory_admin] = lambda: True
        row = (await client.get(base)).json()['items'][0]
        assert (row['entry_name'], row['suggested_by'], row['is_published'], row['verified_at'], row['source_url']) == ('Пекарня', 'owner', False, None, None)
    await engine.dispose()
