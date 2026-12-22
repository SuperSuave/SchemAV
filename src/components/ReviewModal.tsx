import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Highlighter,
  Lock,
  MapPin,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button, Chip, Input, Label, TextArea } from '@heroui/react';
import { AppModal, AppSelect, SelectOption } from './ui/HeroHelpers';
import {
  AnnotationPin,
  AnnotationStatus,
  AnnotationTargetType,
  CanvasSheet,
  ProjectMetadata,
} from '../types/cad';
import {
  getAnnotationKind,
  getAnnotationTargetLabel,
  getAnnotationTargetType,
  getRedlineShapeLabel,
  isReviewReadyForApproval,
  summarizeReview,
} from '../utils/review';

interface ReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  metadata: ProjectMetadata;
  canEdit: boolean;
  canDrawRedline?: boolean;
  selectedDeviceId?: string | null;
  selectedCableId?: string | null;
  onAddComment: (input: {
    sheetId: string;
    targetType: AnnotationTargetType;
    targetId?: string;
    comment: string;
  }) => void;
  onAddReply: (sheetId: string, annotationId: string, comment: string) => void;
  onSetAnnotationStatus: (
    sheetId: string,
    annotationId: string,
    status: AnnotationStatus
  ) => void;
  onDeleteAnnotation: (sheetId: string, annotationId: string) => void;
  onApproveSignOff: () => void;
  onRevokeSignOff: () => void;
  onNavigateToTarget: (
    sheetId: string,
    targetType: AnnotationTargetType,
    targetId?: string
  ) => void;
  onStartRedline: () => void;
}

type ReviewFilter = 'all' | AnnotationStatus;

const FILTERS: Array<{ value: ReviewFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'approved', label: 'Approved' },
];

const TARGET_TYPE_OPTIONS: SelectOption[] = [
  { value: 'sheet', label: 'Whole sheet' },
  { value: 'device', label: 'Device' },
  { value: 'cable', label: 'Cable' },
];

function statusColor(
  status: AnnotationStatus
): 'warning' | 'accent' | 'success' {
  if (status === 'approved') return 'success';
  if (status === 'resolved') return 'accent';
  return 'warning';
}

function getStatusLabel(status: AnnotationStatus): string {
  if (status === 'approved') return 'Approved';
  if (status === 'resolved') return 'Resolved';
  return 'Open';
}

export const ReviewModal: React.FC<ReviewModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  metadata,
  canEdit,
  canDrawRedline = true,
  selectedDeviceId = null,
  selectedCableId = null,
  onAddComment,
  onAddReply,
  onSetAnnotationStatus,
  onDeleteAnnotation,
  onApproveSignOff,
  onRevokeSignOff,
  onNavigateToTarget,
  onStartRedline,
}) => {
  const [selectedSheetId, setSelectedSheetId] = useState(activeSheetId || sheets[0]?.id || '');
  const [targetType, setTargetType] = useState<AnnotationTargetType>('sheet');
  const [targetId, setTargetId] = useState('');
  const [commentText, setCommentText] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<ReviewFilter>('all');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedSheetId(activeSheetId || sheets[0]?.id || '');
    if (selectedCableId) {
      setTargetType('cable');
      setTargetId(selectedCableId);
    } else if (selectedDeviceId) {
      setTargetType('device');
      setTargetId(selectedDeviceId);
    } else {
      setTargetType('sheet');
      setTargetId('');
    }
    setCommentText('');
    setReplyDrafts({});
    setFilter('all');
    // Reset the form only when the modal opens for a new review session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeSheetId, selectedDeviceId, selectedCableId]);

  const summary = useMemo(() => summarizeReview(sheets), [sheets]);

  const threads = useMemo(() => {
    const rows = sheets.flatMap((sheet) =>
      (sheet.annotations || []).map((pin) => ({
        sheetId: sheet.id,
        sheetName: sheet.name,
        sheetNumber: sheet.sheetNumber,
        sheet,
        pin,
      }))
    );
    return rows.sort((a, b) => {
      const aTime = a.pin.updatedAt || a.pin.createdAt || '';
      const bTime = b.pin.updatedAt || b.pin.createdAt || '';
      if (aTime !== bTime) return bTime.localeCompare(aTime);
      return b.pin.createdAt.localeCompare(a.pin.createdAt);
    });
  }, [sheets]);

  if (!isOpen) return null;

  const currentSheet = sheets.find((sheet) => sheet.id === selectedSheetId) || sheets[0];
  const filteredThreads =
    filter === 'all' ? threads : threads.filter((thread) => thread.pin.status === filter);

  const sheetOptions: SelectOption[] = sheets.map((sheet) => ({
    value: sheet.id,
    label: `${sheet.sheetNumber ? `${sheet.sheetNumber} — ` : ''}${sheet.name || 'Untitled sheet'}`,
  }));

  const deviceOptions: SelectOption[] = (currentSheet?.devices || []).map((device) => ({
    value: device.id,
    label: `${device.deviceTag || device.customName || device.model || device.id}${
      device.model && device.deviceTag ? ` · ${device.model}` : ''
    }`,
    description: device.location,
  }));

  const deviceNameById = new Map(
    (currentSheet?.devices || []).map((device) => [
      device.id,
      device.deviceTag || device.customName || device.model || device.id,
    ])
  );

  const cableOptions: SelectOption[] = (currentSheet?.cables || []).map((cable) => ({
    value: cable.id,
    label: cable.cableIdTag || cable.id,
    description: `${deviceNameById.get(cable.fromDeviceId) || cable.fromDeviceId} → ${
      deviceNameById.get(cable.toDeviceId) || cable.toDeviceId
    }`,
  }));

  const targetOptions =
    targetType === 'device' ? deviceOptions : targetType === 'cable' ? cableOptions : [];
  const requiresTarget = targetType !== 'sheet';
  const canSubmitComment =
    canEdit &&
    Boolean(currentSheet) &&
    commentText.trim().length > 0 &&
    (!requiresTarget || Boolean(targetId));

  const approved = Boolean(metadata.signOff?.signed);
  const readyForApproval = isReviewReadyForApproval(sheets);

  const handleSheetChange = (nextSheetId: string) => {
    setSelectedSheetId(nextSheetId);
    setTargetType('sheet');
    setTargetId('');
  };

  const handleTargetTypeChange = (nextType: string) => {
    const type = nextType as AnnotationTargetType;
    setTargetType(type);
    if (!currentSheet) {
      setTargetId('');
      return;
    }
    if (type === 'device') setTargetId(currentSheet.devices[0]?.id || '');
    else if (type === 'cable') setTargetId(currentSheet.cables[0]?.id || '');
    else setTargetId('');
  };

  const handleSubmitComment = () => {
    if (!canSubmitComment || !currentSheet) return;
    onAddComment({
      sheetId: currentSheet.id,
      targetType,
      targetId: requiresTarget ? targetId : undefined,
      comment: commentText.trim(),
    });
    setCommentText('');
  };

  const replyKey = (sheetId: string, pinId: string) => `${sheetId}:${pinId}`;

  const handleSubmitReply = (sheetId: string, pin: AnnotationPin) => {
    const key = replyKey(sheetId, pin.id);
    const draft = (replyDrafts[key] || '').trim();
    if (!canEdit || !draft) return;
    onAddReply(sheetId, pin.id, draft);
    setReplyDrafts((prev) => ({ ...prev, [key]: '' }));
  };

  const filterCount = (value: ReviewFilter): number => {
    if (value === 'all') return summary.total;
    return summary[value];
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Design Review & Approvals"
      subtitle="Comments tied to sheets, devices, or cables, redline markups, and sign-off approval"
      icon={<MessageSquare className="w-4 h-4" />}
      maxWidthClass="max-w-5xl"
      dialogClassName="max-h-[93vh]"
      bodyClassName="p-4 sm:p-5"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-[11px] text-muted">
            {summary.total} review item{summary.total === 1 ? '' : 's'} · {summary.open} open ·{' '}
            {summary.redlines} redline{summary.redlines === 1 ? '' : 's'}
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Approval status */}
        <section
          className={`rounded-xl border p-3.5 space-y-2 ${
            approved
              ? 'border-emerald-500/35 bg-emerald-500/5'
              : !readyForApproval
              ? 'border-amber-500/35 bg-amber-500/5'
              : 'border-sky-500/35 bg-sky-500/5'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                  approved
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                }`}
              >
                {approved ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground flex flex-wrap items-center gap-2">
                  <span>Design Approval</span>
                  <Chip
                    size="sm"
                    variant="soft"
                    color={approved ? 'success' : readyForApproval ? 'accent' : 'warning'}
                    className="h-5 text-[10px] font-mono uppercase"
                  >
                    {approved ? 'Approved' : readyForApproval ? 'Ready' : 'Open items'}
                  </Chip>
                </div>
                <p className="text-[11px] text-muted mt-0.5">
                  {approved
                    ? 'This design is approved for sign-off. The stamp appears on exports.'
                    : readyForApproval
                    ? 'No open comments or redlines remain. The design is ready for sign-off approval.'
                    : `Resolve ${summary.open} open review item${
                        summary.open === 1 ? '' : 's'
                      } before sign-off approval.`}
                </p>
                {approved && metadata.signOff?.signee && (
                  <p className="text-[10px] font-mono text-emerald-300 mt-1">
                    Approved by {metadata.signOff.signee}
                    {metadata.signOff.signedAt ? ` · ${metadata.signOff.signedAt}` : ''}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {approved ? (
                canEdit ? (
                  <span title="Remove the approval stamp and return the review to open.">
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={onRevokeSignOff}
                      className="h-7 px-2.5 text-[11px] gap-1.5"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Revoke Approval
                    </Button>
                  </span>
                ) : null
              ) : (
                <span
                  title={
                    !canEdit
                      ? 'Viewer mode is read-only. Open Team Workspace to switch role.'
                      : !readyForApproval
                      ? 'Resolve all open comments and redlines before approval.'
                      : undefined
                  }
                >
                  <Button
                    size="sm"
                    variant="primary"
                    onPress={onApproveSignOff}
                    isDisabled={!canEdit || !readyForApproval}
                    className="h-7 px-2.5 text-[11px] gap-1.5"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Approve for Sign-off
                  </Button>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-2 text-[10px]">
            <span className="text-muted">Open</span>
            <span className="font-mono text-amber-300">{summary.open}</span>
            <span className="text-muted">Resolved</span>
            <span className="font-mono text-sky-300">{summary.resolved}</span>
            <span className="text-muted">Approved</span>
            <span className="font-mono text-emerald-300">{summary.approved}</span>
            <span className="text-muted">Redlines</span>
            <span className="font-mono text-rose-300">{summary.redlines}</span>
            {!canEdit && (
              <span className="ml-auto inline-flex items-center gap-1 text-amber-300">
                <Lock className="w-3 h-3" />
                Viewer mode: review actions are read-only.
              </span>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-4">
          {/* Review threads */}
          <section className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wide flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                Review Threads
              </h3>
              <div className="flex flex-wrap items-center gap-1">
                {FILTERS.map((item) => {
                  const active = filter === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilter(item.value)}
                      className={`rounded-md border px-2 py-1 text-[10px] font-medium transition cursor-pointer ${
                        active
                          ? 'border-sky-400/60 bg-sky-400/10 text-sky-200'
                          : 'border-border bg-background/40 text-muted hover:text-foreground'
                      }`}
                    >
                      {item.label}{' '}
                      <span className="font-mono opacity-80">{filterCount(item.value)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredThreads.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-muted space-y-1">
                <MessageSquare className="w-5 h-5 mx-auto opacity-60" />
                <p className="text-xs">
                  {threads.length === 0
                    ? 'No comments or redlines yet.'
                    : `No ${filter === 'all' ? '' : getStatusLabel(filter).toLowerCase()} review items.`}
                </p>
                <p className="text-[11px]">
                  Add a comment tied to this sheet, a device, or a cable. Use Redline to draw markup
                  directly on the sheet.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5 lg:max-h-[420px] lg:overflow-y-auto pr-1">
                {filteredThreads.map(({ sheet, pin }) => {
                  const kind = getAnnotationKind(pin);
                  const isRedline = kind === 'redline';
                  const resolvedTargetType = getAnnotationTargetType(pin);
                  const targetLabel = getAnnotationTargetLabel(pin, sheet);
                  const key = replyKey(sheet.id, pin.id);
                  const draft = replyDrafts[key] || '';
                  const sheetRef = sheet.sheetNumber || sheet.name || 'Sheet';
                  const targetSummary =
                    resolvedTargetType === 'sheet'
                      ? `${sheetRef} · Sheet`
                      : `${sheetRef} · ${
                          resolvedTargetType === 'device' ? 'Device' : 'Cable'
                        } ${targetLabel}`;

                  return (
                    <li
                      key={`${sheet.id}-${pin.id}`}
                      data-review-thread={pin.id}
                      className="rounded-xl border border-border bg-background/55 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip
                          size="sm"
                          variant="soft"
                          color={statusColor(pin.status)}
                          className="h-5 px-1.5 text-[10px] font-mono uppercase"
                        >
                          {getStatusLabel(pin.status)}
                        </Chip>
                        {isRedline && pin.redline && (
                          <Chip
                            size="sm"
                            variant="soft"
                            color="danger"
                            className="h-5 px-1.5 text-[10px] font-mono"
                          >
                            <Highlighter className="w-2.5 h-2.5 mr-0.5" />
                            Redline · {getRedlineShapeLabel(pin.redline.shape)}
                          </Chip>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onNavigateToTarget(sheet.id, resolvedTargetType, pin.targetId)
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-secondary/50 px-2 py-0.5 text-[10px] text-muted hover:text-foreground cursor-pointer"
                          aria-label={`Open ${targetSummary} on the schematic`}
                          title="Open this target on the sheet"
                        >
                          <MapPin className="w-2.5 h-2.5" />
                          {targetSummary}
                        </button>
                        <span className="ml-auto text-[10px] font-mono text-muted">
                          {pin.createdAt}
                        </span>
                      </div>

                      <p className="text-[11px] text-foreground/90 break-words whitespace-pre-wrap">
                        {pin.comment}
                      </p>
                      <div className="text-[10px] text-muted">
                        {pin.author}
                        {pin.status === 'approved' && pin.approvedBy && (
                          <span>
                            {' '}
                            · Approved by {pin.approvedBy}
                            {pin.approvedAt ? ` · ${pin.approvedAt}` : ''}
                          </span>
                        )}
                        {pin.status === 'resolved' && pin.resolvedBy && (
                          <span>
                            {' '}
                            · Resolved by {pin.resolvedBy}
                            {pin.resolvedAt ? ` · ${pin.resolvedAt}` : ''}
                          </span>
                        )}
                      </div>

                      {pin.replies && pin.replies.length > 0 && (
                        <ul className="space-y-1.5 border-l-2 border-border pl-2.5">
                          {pin.replies.map((reply) => (
                            <li key={reply.id} className="text-[11px]">
                              <div className="flex items-center gap-1.5 text-[10px] text-muted">
                                <span className="font-medium text-foreground/80">
                                  {reply.author}
                                </span>
                                <span className="font-mono">{reply.createdAt}</span>
                              </div>
                              <p className="text-muted break-words">{reply.comment}</p>
                            </li>
                          ))}
                        </ul>
                      )}

                      {canEdit && (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {pin.status === 'open' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onPress={() =>
                                  onSetAnnotationStatus(sheet.id, pin.id, 'resolved')
                                }
                                className="h-6 px-2 text-[10px]"
                              >
                                Resolve
                              </Button>
                            )}
                            {pin.status !== 'approved' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onPress={() =>
                                  onSetAnnotationStatus(sheet.id, pin.id, 'approved')
                                }
                                className="h-6 px-2 text-[10px] gap-1"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Approve
                              </Button>
                            )}
                            {pin.status !== 'open' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onPress={() => onSetAnnotationStatus(sheet.id, pin.id, 'open')}
                                className="h-6 px-2 text-[10px] text-muted"
                              >
                                Reopen
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              isIconOnly
                              aria-label={`Delete review item ${pin.id}`}
                              onPress={() => onDeleteAnnotation(sheet.id, pin.id)}
                              className="h-6 w-6 min-w-6 text-muted hover:text-rose-300"
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Input
                              value={draft}
                              onChange={(event) =>
                                setReplyDrafts((prev) => ({
                                  ...prev,
                                  [key]: event.target.value,
                                }))
                              }
                              placeholder="Write a reply..."
                              aria-label={`Reply to review item ${pin.id}`}
                              maxLength={400}
                              className="flex-1 h-7 text-[11px]"
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              isDisabled={!draft.trim()}
                              onPress={() => handleSubmitReply(sheet.id, pin)}
                              className="h-7 px-2.5 text-[10px]"
                            >
                              Reply
                            </Button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Add comment + redline */}
          <aside className="space-y-3">
            <section className="rounded-xl border border-border bg-background/60 p-3 space-y-2.5">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wide">
                Add Comment
              </h3>
              {!canEdit && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 text-[10px] text-amber-300">
                  Viewer mode is read-only. Switch to Editor or Owner in Team Workspace to add
                  comments.
                </p>
              )}
              <div className="space-y-1">
                <Label className="text-[10px] text-muted">Sheet</Label>
                <AppSelect
                  ariaLabel="Comment sheet"
                  value={currentSheet?.id || ''}
                  onChange={handleSheetChange}
                  options={sheetOptions}
                  isDisabled={!canEdit || sheets.length === 0}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted">Attach to</Label>
                  <AppSelect
                    ariaLabel="Comment target type"
                    value={targetType}
                    onChange={handleTargetTypeChange}
                    options={TARGET_TYPE_OPTIONS}
                    isDisabled={!canEdit}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted">
                    {targetType === 'sheet'
                      ? 'Target'
                      : targetType === 'device'
                      ? 'Device'
                      : 'Cable'}
                  </Label>
                  {targetType === 'sheet' ? (
                    <div className="flex h-8 items-center rounded-lg border border-border bg-background/40 px-2.5 text-[11px] text-muted">
                      {currentSheet?.sheetNumber || 'Sheet'} · whole sheet
                    </div>
                  ) : targetOptions.length === 0 ? (
                    <div className="flex h-8 items-center rounded-lg border border-dashed border-border px-2.5 text-[10px] text-muted">
                      None on this sheet
                    </div>
                  ) : (
                    <AppSelect
                      ariaLabel={`Comment ${targetType}`}
                      value={targetId}
                      onChange={setTargetId}
                      options={targetOptions}
                      isDisabled={!canEdit}
                    />
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted">Comment</Label>
                <TextArea
                  aria-label="New review comment"
                  value={commentText}
                  onChange={(event) => setCommentText(event.target.value)}
                  placeholder="e.g. Confirm display mount height and cable slack at this location..."
                  rows={3}
                  maxLength={800}
                  disabled={!canEdit}
                  className="w-full text-[11px]"
                />
              </div>
              <Button
                size="sm"
                variant="primary"
                onPress={handleSubmitComment}
                isDisabled={!canSubmitComment}
                className="w-full h-8 text-[11px] justify-center"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Add Comment
              </Button>
              {!currentSheet && (
                <p className="text-[10px] text-amber-300">Add a sheet before posting comments.</p>
              )}
            </section>

            <section className="rounded-xl border border-border bg-background/60 p-3 space-y-2">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wide flex items-center gap-1.5">
                <Highlighter className="w-3.5 h-3.5 text-rose-400" />
                Redline Markup
              </h3>
              <p className="text-[11px] text-muted leading-relaxed">
                Draw a box, arrow, or freehand mark directly on the schematic. Redlines appear on
                the canvas and in the review thread list.
              </p>
              <span
                title={
                  !canEdit
                    ? 'Viewer mode is read-only. Open Team Workspace to switch role.'
                    : !canDrawRedline
                    ? 'Switch to Design mode to draw redlines.'
                    : undefined
                }
              >
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={onStartRedline}
                  isDisabled={!canEdit || !canDrawRedline}
                  className="w-full h-8 text-[11px] justify-center gap-1.5"
                >
                  <Highlighter className="w-3.5 h-3.5 text-rose-400" />
                  Draw Redline on Sheet
                </Button>
              </span>
              <p className="text-[10px] text-muted">
                Canvas shortcut: press <span className="font-mono text-foreground/80">R</span>.
                Choose Box, Arrow, or Freehand in the bottom canvas bar.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </AppModal>
  );
};
