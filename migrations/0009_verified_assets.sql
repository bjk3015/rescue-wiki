-- Make verified files eligible. Existing publication pointers stay unchanged.
UPDATE assets SET access_state='approved'
WHERE access_state='private' AND (
  EXISTS (SELECT 1 FROM equipment_assets e WHERE e.asset_id=assets.id
    AND e.verified_at IS NOT NULL AND e.cleanup_candidate_at IS NULL)
  OR EXISTS (SELECT 1 FROM reference_asset_checks r WHERE r.asset_id=assets.id
    AND r.verified_at IS NOT NULL AND r.cleanup_candidate_at IS NULL)
  -- Insight uploads have always marked files private only after validation and R2 storage.
  OR EXISTS (SELECT 1 FROM insight_assets i WHERE i.asset_id=assets.id)
);

DROP TRIGGER insight_draft_images;
CREATE TRIGGER insight_draft_images BEFORE UPDATE OF document ON insight_posts
WHEN EXISTS (
  SELECT 1 FROM json_tree(NEW.document) n WHERE n.key='assetId' AND NOT EXISTS (
    SELECT 1 FROM insight_assets i JOIN assets a ON a.id=i.asset_id
    WHERE i.post_id=NEW.id AND i.asset_id=n.value AND a.access_state IN ('private','approved')
  )
)
BEGIN
  SELECT RAISE(ABORT,'invalid insight image');
END;
