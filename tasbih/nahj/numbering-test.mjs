import assert from "node:assert/strict";
import { hikmahNumber } from "./numbering.mjs";

const cases = [
  ["حکمت سیصد و شصت و هفتم", 367],
  ["حکمت چهارصد و بیست و یکم", 421],
  ["حکمت دویست و بیست و هشتم", 228],
  ["حکمت ۲۲۷", 227],
  ["حکمت ٤١٧", 417],
  ["حکمت اول", 1],
  ["حکمت سی ام", 30],
  ["خطبه اول", null],
  ["", null]
];
for (const [title, expected] of cases) {
  assert.equal(hikmahNumber(title), expected, title);
}
console.log("Nahj Persian title-number parser: PASS");
