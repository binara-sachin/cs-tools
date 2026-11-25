// Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
//
// WSO2 LLC. licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
  Typography,
} from "@wso2/oxygen-ui";
import { CheckCircle, ChevronDown, Clock } from "@wso2/oxygen-ui-icons-react";
import { useState, type JSX, type ReactNode } from "react";
import { useAddProductDiscussionComment } from "@features/csm-cases/api/useProductDiscussionActions";
import {
  ProductDiscussionActionStateContext,
  useComposedKey,
  useProductDiscussionActionContext,
  useProductDiscussionActionState,
  type ProductDiscussionActionContext,
} from "@features/csm-cases/components/productDiscussionActionState";
import type {
  ProductGitHubCommand,
  ProductDiscussionDetail,
} from "@features/csm-cases/types/productWorkItems";
import { requestWasAnswered } from "@features/csm-cases/utils/productWorkItems";
import { usePortalAccess } from "@context/current-user/usePortalAccess";

const MAX_COMMENT_CHARS = 60000;

/** Comment box under the conversation. */
export function ProductDiscussionCommentBox({
  item,
  ctx,
  onDraftChange,
}: {
  item: ProductDiscussionDetail;
  ctx: ProductDiscussionActionContext;
  /** Called when the text becomes non-empty or empty (the page reports an
   * unsent draft to its tab). */
  onDraftChange?: (hasText: boolean) => void;
}): JSX.Element | null {
  const { canWrite } = usePortalAccess();
  const [text, setText] = useState("");
  const add = useAddProductDiscussionComment(item.id);
  const key = useComposedKey();
  if (!canWrite || item.linkState !== "ACTIVE") return null;

  const body = text.trim();
  const tooLong = body.length > MAX_COMMENT_CHARS;

  const send = (): void => {
    if (!body || tooLong || add.isPending) return;
    ctx.setActionError(null);
    add.mutate(
      { body, idempotencyKey: key.keyFor(body) },
      {
        onSuccess: () => {
          key.clear();
          setText("");
          onDraftChange?.(false);
        },
        onError: (e) => {
          if (requestWasAnswered(e)) key.clear();
          ctx.setActionError(e.message);
        },
      },
    );
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <TextField
        label="Comment"
        multiline
        minRows={3}
        fullWidth
        size="small"
        value={text}
        disabled={add.isPending}
        onChange={(e) => {
          setText(e.target.value);
          onDraftChange?.(e.target.value.length > 0);
        }}
        error={tooLong}
        helperText={tooLong ? `Comments are limited to ${MAX_COMMENT_CHARS} characters.` : undefined}
      />
      <Box>
        <Button
          size="small"
          variant="contained"
          onClick={send}
          disabled={!body || tooLong || add.isPending}
          sx={{ textTransform: "none" }}
        >
          Send
        </Button>
      </Box>
    </Box>
  );
}

/** Shares one write-back state (see `useProductDiscussionActionState`) between the
 * header's "Change state" menu and the pending / failed rows elsewhere. */
export function ProductDiscussionActionsProvider({
  item,
  ctx,
  children,
}: {
  item: ProductDiscussionDetail;
  ctx: ProductDiscussionActionContext;
  children: ReactNode;
}): JSX.Element {
  const state = useProductDiscussionActionState(item, ctx);
  return (
    <ProductDiscussionActionStateContext.Provider value={state}>
      {children}
    </ProductDiscussionActionStateContext.Provider>
  );
}

const STATE_ACTION_ICON = {
  move: <Clock size={16} />,
  close: <CheckCircle size={16} />,
};

/** "Change state" dropdown, styled like the case's: "Waiting on Product Team"
 * and "Close" (which opens a confirmation). A disabled item says why. Renders
 * nothing for a user who cannot write. */
export function ProductDiscussionStateMenu({ item }: { item: ProductDiscussionDetail }): JSX.Element | null {
  const state = useProductDiscussionActionContext();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!state || !state.canWrite) return null;
  const { confirm } = state;

  return (
    <>
      <Button
        size="small"
        variant="contained"
        color="primary"
        endIcon={<ChevronDown size={16} />}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        Change state
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        // Disabled items stay reachable with the arrow keys, so their reason
        // can be read by keyboard and screen-reader users too.
        slotProps={{ list: { disabledItemsFocusable: true } }}
      >
        {state.actions.map((a) => (
          <MenuItem
            key={a.key}
            disabled={!!a.disabledReason}
            onClick={() => {
              if (a.disabledReason) return;
              setAnchor(null);
              a.run();
            }}
            // MUI fades a disabled item to 38%; the reason must stay readable, so
            // the item keeps full opacity and only the icon and label are muted.
            sx={{ gap: 1.25, minHeight: 36, "&.Mui-disabled": { opacity: 1 } }}
          >
            <Box
              sx={{
                color: a.key === "close" ? "warning.main" : "primary.main",
                display: "flex",
                opacity: a.disabledReason ? 0.4 : 1,
              }}
            >
              {STATE_ACTION_ICON[a.key]}
            </Box>
            <ListItemText
              primary={a.label}
              secondary={a.disabledReason ?? undefined}
              slotProps={{
                primary: a.disabledReason ? { sx: { color: "text.disabled" } } : undefined,
                secondary: { variant: "caption", sx: { color: "text.secondary" } },
              }}
            />
          </MenuItem>
        ))}
      </Menu>

      <Dialog
        open={confirm.open}
        onClose={confirm.onCancel}
        aria-labelledby="close-product-discussion-title"
      >
        <DialogTitle id="close-product-discussion-title">Close discussion</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Close {item.github.owner}/{item.github.repository}#{item.github.issueNumber} on GitHub?
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            autoFocus
            onClick={confirm.onCancel}
            disabled={confirm.pending}
            sx={{ textTransform: "none" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={confirm.onConfirm}
            disabled={confirm.pending}
            sx={{ textTransform: "none" }}
          >
            Close discussion
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function FailedRow({
  label,
  cmd,
}: {
  label: string;
  cmd: ProductGitHubCommand;
}): JSX.Element | null {
  const state = useProductDiscussionActionContext();
  if (!state) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <Typography variant="body2" color="error">
        {label} failed{cmd.lastError ? `: ${cmd.lastError}` : ""}
      </Typography>
      <Button
        size="small"
        variant="outlined"
        disabled={state.busy}
        onClick={() => state.retry(cmd.id)}
        sx={{ textTransform: "none" }}
      >
        Retry
      </Button>
    </Box>
  );
}

/** Pending, "waiting for GitHub" and failed (with Retry) rows of the state
 * changes. Renders nothing for a non-writer or when there is nothing to say. */
export function ProductDiscussionActionStatus(): JSX.Element | null {
  const state = useProductDiscussionActionContext();
  if (!state || !state.canWrite) return null;
  const { movePending, closePending, showAwaiting, moveFailed, closeFailed } = state;
  if (!movePending && !closePending && !showAwaiting && !moveFailed && !closeFailed) return null;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
      {movePending && (
        <Typography variant="body2" color="text.secondary">
          Move to WOW pending
        </Typography>
      )}
      {closePending && (
        <Typography variant="body2" color="text.secondary">
          Close pending
        </Typography>
      )}
      {showAwaiting && (
        <Typography variant="body2" color="text.secondary">
          Waiting for GitHub to confirm
        </Typography>
      )}
      {moveFailed && <FailedRow label="Move to WOW" cmd={moveFailed} />}
      {closeFailed && <FailedRow label="Close" cmd={closeFailed} />}
    </Box>
  );
}
