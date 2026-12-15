-- 0122 (owner 15-12-2026, photo of the old packet label): the packet label shows the batch, total ct, pieces, max / min size,
-- average height, the date it was made and the machine. box_board gives each block its length and width, and each box its created_at.
do $$ declare d text; n text; begin
  d := pg_get_functiondef('box_board()'::regprocedure);
  if position('''created_at'', b.created_at' in d) = 0 then
    n := replace(d, '''in_box_id'', b.in_box_id,', '''in_box_id'', b.in_box_id, ''created_at'', b.created_at,');
    n := replace(n, '''cell'', bc.cell_no)', '''cell'', bc.cell_no, ''length'', k.length, ''width'', k.width)');
    if n = d or position('k.length' in n) = 0 or position('b.created_at' in n) = 0 then raise exception 'box_board changed: 0122 not applied'; end if;
    execute n;
  end if;
end $$;
