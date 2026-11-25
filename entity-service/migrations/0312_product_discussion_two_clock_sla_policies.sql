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

-- Product discussion SLA, second scheme: two clocks per priority, an Acknowledgement
-- (RESPONSE) clock and a Resolution (RESOLUTION) clock. It replaces the single
-- RESOLUTION policy per priority of migration 0307.
--
--   Priority  RESPONSE (duration, calendar)              RESOLUTION
--   P0        "Product Discussion P0 Response"  1h  24x7        none
--   P1        "... P1 Acknowledgement"          8h  24x7        "... P1 Resolution"  24h 24x7
--   P2        "... P2 Acknowledgement"          12h 12x5 IST    "... P2 Resolution"  24h 12x5 IST
--   P3        "... P3 Acknowledgement"          12h 12x5 IST    "... P3 Resolution"  60h 12x5 IST
--
-- "Acknowledged" is a fact of internal/slacondition (field `acknowledged`): the first
-- comment written on GitHub by a login that is not one of the portal's own accounts.
-- The RESPONSE clock completes at that comment's time, or when the issue is resolved or
-- closed first. The start condition carries `acknowledgedISEMPTY` on purpose:
-- registration is blocked only by an OPEN clock of the same policy, so without it every
-- later recalculation would register a fresh back-dated response clock after the
-- completed one. Both clocks pause while the issue waits on CS (waits_on = CS).
-- A Feature Request has no priority and gets no clock.
--
-- The three 0307 policies are retired (is_active = FALSE), not deleted: their rows keep
-- the clocks already recorded for closed discussions, which keep their old results.
-- This is the first migration that UPDATEs sla_policy. Open discussions move to the new
-- policies when the engine next converges them.
--
-- Safe to run again: the retirement only touches rows still active, and a policy is
-- inserted only when no row with its name and applies_to exists.

UPDATE sla_policy
   SET is_active = FALSE, updated_on = NOW(), updated_by = 'migration-0312'
 WHERE applies_to = 'PRODUCT_DISCUSSION'
   AND name IN ('Product Discussion P1', 'Product Discussion P2', 'Product Discussion P3')
   AND is_active IS DISTINCT FROM FALSE;

INSERT INTO sla_policy (
    id, created_on, updated_on, created_by, updated_by, name, is_active, target, duration,
    schedule, retroactive, when_to_cancel, when_to_resume, start_condition, stop_condition,
    pause_condition, source, applies_to)
SELECT gen_random_uuid(), NOW(), NOW(), 'migration-0312', 'migration-0312',
       v.name, TRUE, v.target::sla_policy_target_enum, v.duration::interval,
       v.schedule, TRUE, 'NEVER'::sla_policy_when_to_cancel_enum,
       'PAUSE_CONDITIONS_ARE_NOT_MET'::sla_policy_when_to_resume_enum,
       v.start_condition, v.stop_condition, 'waits_on=CS',
       'CSM'::sla_source_enum, 'PRODUCT_DISCUSSION'
FROM (VALUES
    ('Product Discussion P0 Response',       'RESPONSE',   '1 hours',  'CS 24x7',     'priority=P0^stateNOT INRESOLVED,CLOSED^acknowledgedISEMPTY', 'acknowledgedISNOTEMPTY^ORstateINRESOLVED,CLOSED'),
    ('Product Discussion P1 Acknowledgement', 'RESPONSE',   '8 hours',  'CS 24x7',     'priority=P1^stateNOT INRESOLVED,CLOSED^acknowledgedISEMPTY', 'acknowledgedISNOTEMPTY^ORstateINRESOLVED,CLOSED'),
    ('Product Discussion P2 Acknowledgement', 'RESPONSE',   '12 hours', 'CS 12x5 IST', 'priority=P2^stateNOT INRESOLVED,CLOSED^acknowledgedISEMPTY', 'acknowledgedISNOTEMPTY^ORstateINRESOLVED,CLOSED'),
    ('Product Discussion P3 Acknowledgement', 'RESPONSE',   '12 hours', 'CS 12x5 IST', 'priority=P3^stateNOT INRESOLVED,CLOSED^acknowledgedISEMPTY', 'acknowledgedISNOTEMPTY^ORstateINRESOLVED,CLOSED'),
    ('Product Discussion P1 Resolution',      'RESOLUTION', '24 hours', 'CS 24x7',     'priority=P1^stateNOT INRESOLVED,CLOSED', 'stateINRESOLVED,CLOSED'),
    ('Product Discussion P2 Resolution',      'RESOLUTION', '24 hours', 'CS 12x5 IST', 'priority=P2^stateNOT INRESOLVED,CLOSED', 'stateINRESOLVED,CLOSED'),
    ('Product Discussion P3 Resolution',      'RESOLUTION', '60 hours', 'CS 12x5 IST', 'priority=P3^stateNOT INRESOLVED,CLOSED', 'stateINRESOLVED,CLOSED')
) AS v(name, target, duration, schedule, start_condition, stop_condition)
WHERE NOT EXISTS (
    SELECT 1 FROM sla_policy sp WHERE sp.name = v.name AND sp.applies_to = 'PRODUCT_DISCUSSION'
);
