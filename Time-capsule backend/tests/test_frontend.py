def test_fastapi_serves_the_frontend_and_keeps_the_api_routes(client):
    homepage = client.get("/app/")
    assert homepage.status_code == 200
    assert homepage.headers["Content-Type"].startswith("text/html")
    assert 'href="signup.html?next=%2Fapp%2Fcreate.html"' in homepage.text

    for path in (
        "index.html", "login.html", "signup.html", "home.html", "dashboard.html",
        "create.html", "capsule.html", "feed.html", "friends.html", "profile.html",
        "css/styles.css", "css/tokens.css", "css/components.css", "css/pages.css",
        "img/favicon.svg", "js/api.js", "js/nav.js", "js/ui.js",
        "js/legacy-demo.js", "js/capsule-owner.js", "js/attachments.js",
        "js/song.js", "js/on-this-day.js", "js/dig-up.js",
    ):
        assert client.get(f"/app/{path}").status_code == 200, path
    assert "0;url=home.html" in client.get("/app/dashboard.html").text
    assert isinstance(client.get("/app/capsules.json").json(), list)
    assert client.get("/app", follow_redirects=False).headers["Location"].endswith("/app/")

    redirect = client.get("/", follow_redirects=False)
    assert redirect.status_code == 307
    assert redirect.headers["Location"] == "/app/"
    assert client.get("/docs").status_code == 200
    assert client.get("/healthz").json() == {"status": "ok"}
    assert client.get("/capsules").json() == []


def test_frontend_does_not_serve_repository_files(client):
    for path in ("README.md", "PRODUCT.md", ".git/config", "Time-capsule%20backend/requirements.txt"):
        assert client.get(f"/app/{path}").status_code == 404


def test_local_live_server_keeps_access_to_the_api(client):
    origin = "http://127.0.0.1:5500"
    response = client.options(
        "/capsules",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization, content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["Access-Control-Allow-Origin"] == origin


def test_signed_out_landing_sends_new_writers_through_sign_up(client):
    homepage = client.get("/app/").text
    assert 'href="signup.html?next=%2Fapp%2Fcreate.html"' in homepage


def test_auth_forms_submit_explicitly(client):
    for page in ("login.html", "signup.html"):
        assert '<button type="submit"' in client.get(f"/app/{page}").text, page


def test_frontend_files_are_revalidated_after_each_deploy(client):
    # Без этого CDN часами отдаёт старые JS-модули после деплоя.
    for path in ("/app/", "/app/capsule.html", "/app/js/capsule.js", "/app/css/styles.css"):
        assert client.get(path).headers["Cache-Control"] in {"no-cache", "no-store"}, path


def test_presentation_deck_is_served_without_the_notes(client):
    page = client.get("/presentation/")
    assert page.status_code == 200 and "<title>Time Capsule</title>" in page.text
    assert client.get("/presentation/img/valley-day.webp").status_code == 200
    assert client.get("/presentation/README.md").status_code == 404
    assert client.get("/presentation/DEFENSE-PREP.md").status_code == 404
