"""Guard the Web inputs shared by the two release image builds."""
from pathlib import Path
import unittest


IMAGES = Path(__file__).resolve().parents[1] / "deploy/aliyun/images"


def rules(service):
    text = (IMAGES / f"{service}.Dockerfile.dockerignore").read_text()
    return [line.strip() for line in text.splitlines() if line.strip() and not line.startswith("#")]


class ReleaseImageContexts(unittest.TestCase):
    def test_revision_only_invalidates_release_metadata_and_the_sha_length_check(self):
        for service in ("api", "web"):
            dockerfile = (IMAGES / f"{service}.Dockerfile").read_text()
            before, after = dockerfile.split("ARG SOURCE_REVISION\n")
            self.assertNotIn("SOURCE_REVISION", before)
            self.assertIn("LABEL org.opencontainers.image.revision=$SOURCE_REVISION", after)
            self.assertEqual([line for line in after.splitlines() if line.startswith(("COPY ", "RUN "))],
                             ['RUN test "${#SOURCE_REVISION}" = 40'])

    def test_only_api_ignores_web_routes_and_public_assets(self):
        api, web = rules("api"), rules("web")
        for path in ("apps/web/app", "apps/web/public"):
            self.assertIn(path, api)
            self.assertNotIn(path, web)
        self.assertIn("apps/web/tests", api)
        for path in ("apps/web", "apps/web/*", "apps/web/components", "apps/web/lib",
                     "apps/web/features", "apps/web/scripts"):
            self.assertNotIn(path, api, "The API bundles the browser thumbnail renderer")

    def test_web_preserves_imported_preview_fixtures_before_global_exclusions(self):
        web = rules("web")
        self.assertNotIn("apps/web/tests", web)
        self.assertLess(web.index("apps/web/tests/*"), web.index("!apps/web/tests/fixtures"))
        self.assertLess(web.index("!apps/web/tests/fixtures"), web.index("**/.env"))
        for service in ("api", "web"):
            exclusions = rules(service)
            self.assertIn("apps/web/e2e", exclusions)
            self.assertIn("apps/web/playwright*.config.ts", exclusions)
            self.assertIn("apps/web/vitest*.config.ts", exclusions)


if __name__ == "__main__":
    unittest.main()
