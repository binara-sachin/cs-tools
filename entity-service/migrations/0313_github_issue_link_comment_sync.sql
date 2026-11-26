-- Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
--
-- WSO2 LLC. licenses this file to you under the Apache License,
-- Version 2.0 (the "License"); you may not use this file except
-- in compliance with the License.
-- You may obtain a copy of the License at
--
-- http://www.apache.org/licenses/LICENSE-2.0
--
-- Unless required by applicable law or agreed to in writing,
-- software distributed under the License is distributed on an
-- "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
-- KIND, either express or implied.  See the License for the
-- specific language governing permissions and limitations
-- under the License.

-- Watermarks of the reconcile's comment pass (POST /product-work-items/reconcile): when each
-- linked issue's comments were last read in full, and when last read with deletions applied.

ALTER TABLE github_issue_link ADD COLUMN IF NOT EXISTS comments_synced_on TIMESTAMPTZ NULL;
ALTER TABLE github_issue_link ADD COLUMN IF NOT EXISTS comments_full_synced_on TIMESTAMPTZ NULL;
COMMENT ON COLUMN github_issue_link.comments_synced_on IS 'Run start (database clock) of the last reconcile comment pass that read every page for this issue; NULL = never.';
COMMENT ON COLUMN github_issue_link.comments_full_synced_on IS 'Run start of the last full comment pass (all pages, no since; deletions applied); NULL = never.';
