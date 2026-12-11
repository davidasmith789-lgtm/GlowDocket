begin;

-- A card can temporarily take an occupied position while the deck is reordered.
-- Keep uniqueness enforced for other writers and validate the final order here.
alter table public.flashcards
  drop constraint flashcards_deck_id_position_key,
  add constraint flashcards_deck_id_position_key unique (deck_id, position) deferrable initially immediate;

create or replace function public.save_flashcard_deck(deck_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  deck_id_to_save uuid := nullif(deck_payload->>'id', '')::uuid;
  card_id_to_save uuid;
  card jsonb;
  clean_front text;
  clean_back text;
  kept_card_ids uuid[] := '{}';
  next_position int := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if jsonb_typeof(deck_payload->'cards') is distinct from 'array' then
    raise exception 'Send the full card list when saving a deck';
  end if;
  if jsonb_array_length(deck_payload->'cards') > 500 then
    raise exception 'Maximum 500 cards';
  end if;

  if deck_id_to_save is null then
    if (select count(*) from public.flashcard_decks where owner_id = auth.uid()) >= 100 then
      raise exception 'Maximum 100 decks';
    end if;
    insert into public.flashcard_decks (
      owner_id, title, course_name, description, topic_tags, visibility,
      target_date, linked_assignment_id, is_favorite
    ) values (
      auth.uid(), deck_payload->>'title', deck_payload->>'course_name',
      coalesce(deck_payload->>'description', ''),
      array(select jsonb_array_elements_text(coalesce(deck_payload->'topic_tags', '[]'))),
      coalesce(deck_payload->>'visibility', 'private'),
      nullif(deck_payload->>'target_date', '')::date,
      nullif(deck_payload->>'linked_assignment_id', ''),
      coalesce((deck_payload->>'is_favorite')::boolean, false)
    ) returning id into deck_id_to_save;
  else
    update public.flashcard_decks set
      title = deck_payload->>'title',
      course_name = deck_payload->>'course_name',
      description = coalesce(deck_payload->>'description', ''),
      topic_tags = array(select jsonb_array_elements_text(coalesce(deck_payload->'topic_tags', '[]'))),
      visibility = coalesce(deck_payload->>'visibility', 'private'),
      target_date = nullif(deck_payload->>'target_date', '')::date,
      linked_assignment_id = nullif(deck_payload->>'linked_assignment_id', ''),
      is_favorite = coalesce((deck_payload->>'is_favorite')::boolean, false)
    where id = deck_id_to_save and owner_id = auth.uid();
    if not found then
      raise exception 'Not authorized';
    end if;
  end if;

  set constraints public.flashcards_deck_id_position_key deferred;
  for card in
    select value from jsonb_array_elements(deck_payload->'cards') with ordinality
    order by (value->>'position')::int nulls last, ordinality
  loop
    card_id_to_save := nullif(card->>'id', '')::uuid;
    clean_front := regexp_replace(coalesce(card->>'front', ''), '[[:space:]]', '', 'g');
    clean_back := regexp_replace(coalesce(card->>'back', ''), '[[:space:]]', '', 'g');
    if clean_front = '' or clean_back = '' then
      if clean_front <> '' or clean_back <> ''
        or coalesce(card->>'hint', '') ~ '[^[:space:]]'
        or coalesce(card->>'explanation', '') ~ '[^[:space:]]'
        or exists (select 1 from public.flashcards where id = card_id_to_save and deck_id = deck_id_to_save)
      then
        raise exception 'Finish both sides of a card or remove it before saving';
      end if;
      continue;
    end if;

    if card_id_to_save is null or exists (
      select 1 from public.flashcards where id = card_id_to_save and deck_id <> deck_id_to_save
    ) then
      card_id_to_save := gen_random_uuid();
    end if;

    insert into public.flashcards (id, deck_id, front, back, hint, explanation, position)
    values (
      card_id_to_save, deck_id_to_save, card->>'front', card->>'back',
      coalesce(card->>'hint', ''), coalesce(card->>'explanation', ''), next_position
    )
    on conflict (id) do update set
      front = excluded.front, back = excluded.back, hint = excluded.hint,
      explanation = excluded.explanation, position = excluded.position
    where flashcards.deck_id = deck_id_to_save;
    kept_card_ids := array_append(kept_card_ids, card_id_to_save);
    next_position := next_position + 1;
  end loop;

  delete from public.flashcards where deck_id = deck_id_to_save and not (id = any(kept_card_ids));
  set constraints public.flashcards_deck_id_position_key immediate;
  return deck_id_to_save;
end;
$$;

commit;
