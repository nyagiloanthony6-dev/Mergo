-- Second language printed next to English on receipts issued at a branch
alter table branches
  add column receipt_language text check (receipt_language in ('zh', 'hi', 'ar', 'tr', 'fr', 'sw'));
