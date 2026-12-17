-- Check both sides of a move. A shared lock serializes journal writes with a close.
CREATE FUNCTION check_accounting_day(company_id text, effective timestamp) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE cutoff timestamp;
BEGIN
  SELECT "closedThrough" INTO cutoff FROM "Company" WHERE id = company_id FOR SHARE;
  IF effective::date <= cutoff::date THEN
    RAISE EXCEPTION 'Periode akuntansi sudah ditutup' USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE FUNCTION guard_accounting_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'JournalEntry' THEN
    IF TG_OP <> 'INSERT' THEN PERFORM check_accounting_day(OLD."companyId", OLD.date); END IF;
    IF TG_OP <> 'DELETE' THEN PERFORM check_accounting_day(NEW."companyId", NEW.date); END IF;
  ELSE
    IF TG_OP <> 'INSERT' THEN
      PERFORM check_accounting_day("companyId", date) FROM "JournalEntry" WHERE id = OLD."entryId";
    END IF;
    IF TG_OP <> 'DELETE' THEN
      PERFORM check_accounting_day("companyId", date) FROM "JournalEntry" WHERE id = NEW."entryId";
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_journal_day BEFORE INSERT OR UPDATE OR DELETE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION guard_accounting_period();
CREATE TRIGGER guard_line_day BEFORE INSERT OR UPDATE OR DELETE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION guard_accounting_period();
