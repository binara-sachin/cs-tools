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
-- A product discussion can affect many cases (one GitHub issue reported by several
-- customers): one active AFFECTS link per (product discussion, case) pair replaces the
-- one active link per product discussion of 0304. Existing data has at most one active
-- link per product discussion, so it already satisfies the new index.
CREATE UNIQUE INDEX IF NOT EXISTS work_item_link_one_active_affects_per_case_key
    ON work_item_link (from_id, to_id) WHERE kind = 'AFFECTS' AND is_active;
DROP INDEX IF EXISTS work_item_link_one_active_affects_key;
