-- One bounded derivative and one coalescing job per board. Jobs commit with the source revision.
CREATE TABLE whiteboard_thumbnails (
  org_id text NOT NULL,
  board_id uuid NOT NULL,
  generation bigint NOT NULL DEFAULT 1,
  ready_generation bigint,
  png bytea CHECK (octet_length(png) BETWEEN 1 AND 1048576),
  etag text CHECK (etag IS NULL OR length(etag) = 64),
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  claim uuid,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, board_id),
  FOREIGN KEY (org_id, board_id) REFERENCES whiteboards(org_id,id) ON DELETE CASCADE,
  CHECK ((png IS NULL) = (etag IS NULL))
);

CREATE INDEX whiteboard_thumbnails_due ON whiteboard_thumbnails(due_at)
  WHERE ready_generation IS DISTINCT FROM generation;

ALTER TABLE whiteboard_thumbnails ENABLE ROW LEVEL SECURITY;
ALTER TABLE whiteboard_thumbnails FORCE ROW LEVEL SECURITY;
CREATE POLICY whiteboard_thumbnails_tenant ON whiteboard_thumbnails
  USING (org_id=current_setting('app.current_org',true))
  WITH CHECK (org_id=current_setting('app.current_org',true));
GRANT SELECT, INSERT, UPDATE ON whiteboard_thumbnails TO app_rw;

CREATE FUNCTION enqueue_whiteboard_thumbnail() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE target uuid; clear_image boolean;
BEGIN
  IF TG_TABLE_NAME='whiteboards' THEN
    IF OLD.cover_region IS NOT DISTINCT FROM NEW.cover_region THEN RETURN NEW; END IF;
    target := NEW.id;
    clear_image := true;
  ELSE
    IF TG_OP='UPDATE' THEN
      IF OLD.epoch=NEW.epoch AND OLD.seq=NEW.seq THEN RETURN NEW; END IF;
      clear_image := OLD.epoch<>NEW.epoch;
    ELSE
      clear_image := false;
    END IF;
    target := NEW.board_id;
  END IF;
  INSERT INTO whiteboard_thumbnails AS t (org_id,board_id,due_at)
    VALUES (NEW.org_id,target,clock_timestamp()+interval '2 seconds')
  ON CONFLICT (org_id,board_id) DO UPDATE SET
    generation=t.generation+1,
    ready_generation=CASE WHEN clear_image THEN NULL ELSE t.ready_generation END,
    png=CASE WHEN clear_image THEN NULL ELSE t.png END,
    etag=CASE WHEN clear_image THEN NULL ELSE t.etag END,
    requested_at=CASE WHEN t.ready_generation IS NOT DISTINCT FROM t.generation
      OR t.attempts>0 OR t.claim IS NOT NULL THEN clock_timestamp() ELSE t.requested_at END,
    due_at=CASE WHEN t.ready_generation IS NOT DISTINCT FROM t.generation
      OR t.attempts>0 OR t.claim IS NOT NULL THEN clock_timestamp()+interval '2 seconds'
      ELSE LEAST(t.requested_at+interval '10 seconds',clock_timestamp()+interval '2 seconds') END,
    attempts=0;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION enqueue_whiteboard_thumbnail() FROM PUBLIC;

CREATE TRIGGER whiteboard_thumbnail_document
AFTER INSERT OR UPDATE OF epoch,seq ON whiteboard_documents
FOR EACH ROW EXECUTE FUNCTION enqueue_whiteboard_thumbnail();

CREATE TRIGGER whiteboard_thumbnail_cover
AFTER UPDATE OF cover_region ON whiteboards
FOR EACH ROW EXECUTE FUNCTION enqueue_whiteboard_thumbnail();

-- The cross-tenant scheduler sees only a routing envelope. Snapshot access and
-- publication still occur in a tenant transaction behind the exact claimed lease.
CREATE FUNCTION claim_whiteboard_thumbnail(token uuid)
RETURNS TABLE(job_org text,job_board uuid,job_generation text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH next_job AS (
    SELECT org_id,board_id FROM whiteboard_thumbnails
    WHERE ready_generation IS DISTINCT FROM generation AND due_at<=clock_timestamp()
      AND (lease_until IS NULL OR lease_until<=clock_timestamp())
    ORDER BY due_at,org_id,board_id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE whiteboard_thumbnails t
  SET claim=token,lease_until=clock_timestamp()+interval '2 minutes'
  FROM next_job j WHERE t.org_id=j.org_id AND t.board_id=j.board_id
  RETURNING t.org_id,t.board_id,t.generation::text
$$;
REVOKE ALL ON FUNCTION claim_whiteboard_thumbnail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_whiteboard_thumbnail(uuid) TO app_rw;
