import test from "node:test";
import assert from "node:assert/strict";
import {avatarCdnUrl,contactLabel,phoneFromJid} from "../src/lib/star-contact-identity.ts";
test("opaque identity never becomes phone or display label",()=>{
 assert.equal(phoneFromJid("12345678901234@lid"),null);
 assert.equal(contactLabel({display_name:"Contato 12345678901234"}),"Contato sem nome");
 assert.equal(contactLabel({display_name:"Ana",phone:"+5511999999999"}),"Ana");
});
test("profile photos only use HTTPS WhatsApp CDN and no credentials",()=>{
 assert.ok(avatarCdnUrl("https://pps.whatsapp.net/v/a.jpg"));
 for(const u of ["http://pps.whatsapp.net/a","https://pps.whatsapp.net.evil.test/a","https://127.0.0.1/a","https://user@pps.whatsapp.net/a","https://pps.whatsapp.net:8080/a"])assert.equal(avatarCdnUrl(u),null);
});
