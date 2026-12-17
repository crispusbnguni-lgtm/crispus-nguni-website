import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublishedSocialProfiles, safeSocialProfileUrl, SOCIAL_PROFILE_PLATFORMS } from "../src/lib/product/social-profiles.ts";

const profiles = {
  linkedin: "https://www.linkedin.com/in/sample",
  instagram: "https://www.instagram.com/sample/",
  facebook: "https://www.facebook.com/sample",
  youtube: "https://youtu.be/sample",
  tiktok: "https://www.tiktok.com/@sample",
};

test("a published portfolio with contact enabled renders every supported social profile in stable order", () => {
  const result = resolvePublishedSocialProfiles({ profiles, published: true, showContact: true });
  assert.deepEqual(result.map(({ platform }) => platform), SOCIAL_PROFILE_PLATFORMS);
  assert.deepEqual(result.map(({ label }) => label), ["LinkedIn", "Instagram", "Facebook", "YouTube", "TikTok"]);
});

test("social URLs remain hidden unless both publication and the existing contact switch are on", () => {
  assert.deepEqual(resolvePublishedSocialProfiles({ profiles, published: false, showContact: true }), []);
  assert.deepEqual(resolvePublishedSocialProfiles({ profiles, published: true, showContact: false }), []);
});

test("optional persisted order and visibility contract is deterministic and defaults hidden when supplied", () => {
  const result = resolvePublishedSocialProfiles({
    profiles,
    published: true,
    showContact: true,
    order: ["tiktok", "linkedin", "tiktok"],
    visibility: { tiktok: true, linkedin: true },
  });
  assert.deepEqual(result.map(({ platform }) => platform), ["tiktok", "linkedin"]);
});

test("platform URLs require HTTPS, matching platform hosts, no credentials, and safe characters", () => {
  assert.equal(safeSocialProfileUrl("instagram", "https://instagram.com/example"), "https://instagram.com/example");
  for (const value of ["javascript:alert(1)", "http://instagram.com/example", "https://instagram.com.evil.invalid/example", "https://user:pass@instagram.com/x", "https://example.com/profile", "https://instagram.com/a b"]) {
    assert.equal(safeSocialProfileUrl("instagram", value), null, value);
  }
  assert.equal(safeSocialProfileUrl("youtube", "https://youtu.be/video-id"), "https://youtu.be/video-id");
});

test("invalid and empty profiles are omitted without placeholder gaps", () => {
  const result = resolvePublishedSocialProfiles({ profiles: { linkedin: "https://example.com/", instagram: "", facebook: profiles.facebook }, published: true, showContact: true });
  assert.deepEqual(result.map(({ platform }) => platform), ["facebook"]);
});
