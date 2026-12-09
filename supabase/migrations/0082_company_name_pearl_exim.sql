-- Owner 09-12-2026: documents show only "Pearl Exim". Rename only if the name is still the imported one,
-- so a name set later in Admin → Company is never overwritten.
update public.companies set legal_name = 'Pearl Exim'
 where code = 'PEARL' and legal_name = 'Pearl Exim / Pearl LGD Pvt Ltd';
