import test from "node:test";
import assert from "node:assert/strict";
import { createVCard } from "../src/lib/product/vcard-export.ts";

test("vCard includes only selected available contact fields and escapes content", () => {
  const card = createVCard(
    { name: "A, B; C\\D\nNext", title: "Designer", phone: "+254 700 000 000", website: "https://example.test", linkedin: "https://linkedin.com/in/a", instagram: "https://instagram.com/a", facebook: "https://facebook.com/a", youtube: "https://youtube.com/@a", tiktok: "https://tiktok.com/@a" },
    { phone: true, website: false, linkedin: true, instagram: true, facebook: true, youtube: true, tiktok: true },
  );
  assert.match(card, /FN:A\\, B\\; C\\\\D\\nNext/);
  assert.match(card, /TEL;TYPE=WORK,VOICE:\+254700000000/);
  assert.match(card, /X-SOCIALPROFILE;TYPE=linkedin:/);
  assert.match(card, /X-SOCIALPROFILE;TYPE=instagram:/);
  assert.match(card, /X-SOCIALPROFILE;TYPE=facebook:/);
  assert.match(card, /X-SOCIALPROFILE;TYPE=youtube:/);
  assert.match(card, /X-SOCIALPROFILE;TYPE=tiktok:/);
  assert.doesNotMatch(card, /URL:/);
  assert.match(card, /\r\nEND:VCARD\r\n$/);
});

test("vCard does not expose any optional contact field unless selected", () => {
  const card = createVCard({ name: "A", title: "B", phone: "private", website: "https://example.test", linkedin: "https://linkedin.com/in/a", instagram: "https://instagram.com/a", facebook: "https://facebook.com/a", youtube: "https://youtube.com/@a", tiktok: "https://tiktok.com/@a" }, { phone: false, website: false, linkedin: false, instagram: false, facebook: false, youtube: false, tiktok: false });
  assert.doesNotMatch(card, /TEL|URL|SOCIALPROFILE/);
});

test("vCard omits unsafe URLs and malformed phone values even when selected", () => {
  const card = createVCard(
    { name: "A", title: "B", phone: "safe\r\nTEL:+999", website: "javascript:alert(1)", linkedin: "https://user:pass@linkedin.com/profile", instagram: "https://example.invalid/profile" },
    { phone: true, website: true, linkedin: true, instagram: true, facebook: true, youtube: true, tiktok: true },
  );
  assert.doesNotMatch(card, /TEL|URL|SOCIALPROFILE/);
});
