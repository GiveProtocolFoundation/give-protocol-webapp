/**
 * Run with: deno test supabase/functions/_shared/charity-contact-change_test.ts
 */
import {
  assertEquals,
  assertThrows,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { parseNewContact } from "./charity-contact-change.ts";
import { HttpError } from "./json-endpoint.ts";

const REQUEST = {
  contact: "second_contact",
  name: "Ann Lee",
  email: "ann@example.org",
};

Deno.test("stores a phone number in the format it is dialed in", () => {
  assertEquals(
    parseNewContact({
      ...REQUEST,
      phone: " (202) 555-0123 ",
    }).phone,
    "+12025550123",
  );
  assertEquals(
    parseNewContact({
      ...REQUEST,
      phone: "+44 20 7946 0958",
    }).phone,
    "+442079460958",
  );
});

Deno.test("accepts a contact without a phone number", () => {
  assertEquals(parseNewContact(REQUEST).phone, null);
  assertEquals(parseNewContact({ ...REQUEST, phone: "  " }).phone, null);
});

Deno.test("refuses a phone number that can't be dialed", () => {
  for (const phone of ["ask for Ann", "555-0123", "+0 123"]) {
    assertThrows(
      () => parseNewContact({ ...REQUEST, phone }),
      HttpError,
      "valid phone number",
    );
  }
});
