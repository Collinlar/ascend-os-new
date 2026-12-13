// The Documents Settings sections (Documents spec v1.0, section 11).

export type SettingsSection = "appearance" | "business" | "numbering" | "terms" | "delivery";

export const SETTINGS_SECTIONS: Array<{ key: SettingsSection; title: string; what: string }> = [
  { key: "appearance", title: "Appearance", what: "Template, logo and colour" },
  { key: "business", title: "Business information", what: "Name, address, contact details and TIN on documents" },
  { key: "numbering", title: "Numbering", what: "Prefixes and the year in document numbers" },
  { key: "terms", title: "Terms and policies", what: "Default terms and signature areas" },
  { key: "delivery", title: "Delivery preferences", what: "How documents reach customers, and reminders" },
];
