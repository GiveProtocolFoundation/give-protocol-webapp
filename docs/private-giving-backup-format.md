# Private giving records: backup file format

The backup is a single JSON file that the donor downloads from the Private
giving records page. It is made in the browser from the decrypted records and
is **not encrypted**: it exists for the case where the donor has lost their
recovery code, so it must open without it. Anyone who has the file can read it.
The page says so before every download.

File name: `give-protocol-private-giving-YYYY-MM-DD.json`

## Version 1

```json
{
  "format": "give-protocol-private-giving-backup",
  "backup_version": 1,
  "exported_at": "2027-01-15T14:03:22.511Z",
  "record_schema_version": 1,
  "notice": "This file is not encrypted. Anyone who has it can read every record in it. Keep it somewhere safe.",
  "records": [
    {
      "id": "6f0c2f4e-1a43-4d55-9d7e-2b0a3c4d5e6f",
      "created_at": "2026-12-20T18:11:02.000Z",
      "updated_at": "2026-12-20T18:11:02.000Z",
      "data": {
        "schema_version": 1,
        "charity_name": "Hope Kitchen",
        "charity_country": "US",
        "charity_tax_id": "123456789",
        "amount_minor": 10000,
        "deductible_amount_minor": 10000,
        "currency": "USD",
        "donated_at": "2026-12-15",
        "goods_or_services_provided": false,
        "is_recurring": false,
        "vendor_platform": "Givebutter",
        "external_receipt_ref": "GB-88421",
        "registry_lookup_result": {
          "registry_name": "IRS",
          "country": "US",
          "on_list": true,
          "list_date": "2026-12-14",
          "listed_name": "HOPE KITCHEN",
          "listed_tax_id": "123456789"
        },
        "notes": "Year-end gift"
      }
    }
  ]
}
```

### Top level

| Field                   | Type               | Meaning                                      |
| ----------------------- | ------------------ | -------------------------------------------- |
| `format`                | string             | Always `give-protocol-private-giving-backup` |
| `backup_version`        | integer            | Version of this file format; `1`             |
| `exported_at`           | ISO 8601 timestamp | When the file was made                       |
| `record_schema_version` | integer            | Version of the record fields; `1`            |
| `notice`                | string             | Reminder that the file is not encrypted      |
| `records`               | array              | The records                                  |

### Each record

| Field                      | Type               | Meaning                                                                           |
| -------------------------- | ------------------ | --------------------------------------------------------------------------------- |
| `id`                       | UUID               | Record id. Restoring matches on it, so restoring the same file twice adds nothing |
| `created_at`, `updated_at` | ISO 8601 timestamp | When the record was added and last changed                                        |
| `data`                     | object             | The record fields below                                                           |

### Record fields (`data`, schema version 1)

Every field except `schema_version` is optional and may be absent or `null`.

| Field                        | Type           | Meaning                                                                                                                                                                                                                                              |
| ---------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema_version`             | integer        | `1`                                                                                                                                                                                                                                                  |
| `charity_name`               | string, ≤ 200  | Organization as the donor entered it                                                                                                                                                                                                                 |
| `charity_country`            | string         | ISO 3166-1 alpha-2 country code, e.g. `US`, `CA`, `GB`, `MX`                                                                                                                                                                                         |
| `charity_tax_id`             | string, ≤ 40   | National tax ID or charity registration number (9 digits for US EIN; legacy `charity_ein` is still accepted on restore)                                                                                                                              |
| `amount_minor`               | integer ≥ 0    | Amount paid, in minor units (cents)                                                                                                                                                                                                                  |
| `deductible_amount_minor`    | integer ≥ 0    | Deductible amount the receipt states, in minor units                                                                                                                                                                                                 |
| `currency`                   | string         | ISO 4217 code, e.g. `USD`                                                                                                                                                                                                                            |
| `donated_at`                 | string         | Date of the gift, `YYYY-MM-DD`                                                                                                                                                                                                                       |
| `goods_or_services_provided` | boolean        | `false` when the receipt says none were provided                                                                                                                                                                                                     |
| `is_recurring`               | boolean        | Part of a recurring gift                                                                                                                                                                                                                             |
| `vendor_platform`            | string, ≤ 200  | Where the gift was made                                                                                                                                                                                                                              |
| `external_receipt_ref`       | string, ≤ 100  | Receipt or confirmation number                                                                                                                                                                                                                       |
| `registry_lookup_result`     | object         | Result of a published national charity registry lookup, as a dated fact: `registry_name`, `country`, `on_list` (boolean), `list_date` (`YYYY-MM-DD` or null), `listed_name`, `listed_tax_id` (legacy `irs_list_result` is still accepted on restore) |
| `notes`                      | string, ≤ 2000 | The donor's notes                                                                                                                                                                                                                                    |

`registry_lookup_result` records only whether the organization appeared on the
published list (for example, IRS Publication 78 in the US, CRA in Canada, the
Charity Commission in England and Wales, or SAT in Mexico) on a date. It is not
a statement that a gift is deductible; some organizations (such as churches in
the US) can be exempt without being listed.

## Restoring

The donor picks the file on the page. The browser checks it against this
format, skips entries that are not valid, encrypts each record to the donor's
current key and saves it. Records whose `id` the account already has are
skipped. The file itself is never uploaded.

## Other copies

The page also offers a CSV copy (same fields, amounts in major units, with a
header row) and a printable copy that the browser can save as a PDF. These are
for the donor's own use and cannot be restored.
