-- Templates made in Meta (for example the approved Odoo ones) carry a PDF or image header and buttons: keep them so they can be sent as they are.
ALTER TABLE whatsapp_templates
  ADD COLUMN header_format text NOT NULL DEFAULT 'NONE' CHECK (header_format IN ('NONE','TEXT','DOCUMENT','IMAGE','VIDEO','LOCATION')),
  ADD COLUMN buttons jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN unsupported text NOT NULL DEFAULT '';
UPDATE whatsapp_templates SET header_format = 'TEXT' WHERE header_text <> '';
