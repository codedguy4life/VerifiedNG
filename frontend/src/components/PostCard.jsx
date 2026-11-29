import { useState } from "react";
import {
  MessageCircle,
  Heart,
  MapPin,
  Globe2,
  MoreHorizontal,
  Send,
  Flag,
  Pencil,
  Trash2,
  ShieldCheck,
} from "lucide-react";

const formatRelativeTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short" }).format(date);
};

const initials = (name = "U") => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();

const formatDate = (value) => {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const reportReasons = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment" },
  { value: "scam", label: "Scam or fraud" },
  { value: "misinformation", label: "Misinformation" },
  { value: "other", label: "Other" },
];

export default function PostCard({
  post,
  currentUser,
  onReach,
  onComment,
  onEdit,
  onSharePublic,
  onDelete,
  onReport,
}) {
  const [commentText, setCommentText] = useState("");
  const [sendingComment, setSendingComment] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [sendingReport, setSendingReport] = useState(false);
  const [localError, setLocalError] = useState("");
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text || "");
  const [savingEdit, setSavingEdit] = useState(false);

  const author = post.author || {};
  const authorId = author._id || author.id;
  const currentUserId = currentUser?.id || currentUser?._id;

  const isOwner =
    Boolean(authorId) &&
    Boolean(currentUserId) &&
    String(authorId) === String(currentUserId);

  const comments = Array.isArray(post.comments) ? post.comments : [];
  const reactionCount = post.reactionCount ?? post.reactions?.length ?? 0;
  const commentCount = post.commentCount ?? comments.length;

  async function saveEdit(event) {
    event.preventDefault();
    if (!isOwner || !onEdit || savingEdit) return;
    const next = editText.trim();
    if (!next && !post.imageUrl && !post.videoUrl) return;
    setSavingEdit(true); setLocalError("");
    try {
      const saved = await onEdit(post, next);
      if (saved === false) throw new Error("Could not save your changes.");
      setEditing(false);
    } catch (error) {
      setLocalError(error.message || "Could not edit your post.");
    } finally { setSavingEdit(false); }
  }

  async function submitComment(event) {
    event.preventDefault();

    const text = commentText.trim();
    if (!text || sendingComment) return;

    setSendingComment(true);
    setLocalError("");

    try {
      const success = await onComment(post._id, text);

      if (success) {
        setCommentText("");
        setShowComments(true);
      }
    } catch (error) {
      setLocalError(error.message || "Could not add your comment.");
    } finally {
      setSendingComment(false);
    }
  }

  async function submitReport(event) {
    event.preventDefault();

    if (sendingReport) return;

    setSendingReport(true);
    setLocalError("");

    try {
      const success = await onReport(post._id, {
        reason: reportReason,
        details: reportDetails.trim(),
      });

      if (success) {
        setShowReport(false);
        setShowMenu(false);
        setReportDetails("");
      }
    } catch (error) {
      setLocalError(error.message || "Could not submit your report.");
    } finally {
      setSendingReport(false);
    }
  }

  return (
    <article className="post-card card">
      <header className="post-header">
        <div className="post-avatar">
          {author.profilePhoto ? (
            <img src={author.profilePhoto} alt="" className="avatar-image" />
          ) : (
            initials(author.fullName)
          )}
        </div>

        <div className="post-author-info">
          <div className="post-author-name">
            <strong>{author.fullName || "VerifiedNG member"}</strong>
            {author.isVerified && (
              <ShieldCheck
                size={15}
                aria-label="Verified member"
                title="Verified member"
              />
            )}
          </div>

          <div className="post-meta">
            {(post.location?.city || post.location?.state || post.location?.neighborhood || post.location?.area) && (
              <span className="post-meta-chip post-location-chip">
                <MapPin size={11} />
                {[post.location?.neighborhood || post.location?.area || post.location?.city, post.location?.state].filter(Boolean).join(", ")}
              </span>
            )}
            <span className="post-meta-separator" aria-hidden="true">·</span>
            <span className="post-meta-chip post-time-chip">{formatRelativeTime(post.createdAt)}</span>
            <span className="post-meta-separator" aria-hidden="true">·</span>
            <span className="post-meta-chip post-audience-chip">
              {post.audience === "local" ? <MapPin size={11} /> : <Globe2 size={11} />}
              {post.audience === "group" ? "Group members" : post.audience === "local" ? (post.location?.neighborhood || post.location?.area || "My neighbourhood") : "Everyone on VerifiedNG"}
            </span>
          </div>
        </div>

        <div className="post-menu-wrap">
          <button
            type="button"
            className="icon-button"
            aria-label="Post options"
            aria-expanded={showMenu}
            onClick={() => setShowMenu((value) => !value)}
          >
            <MoreHorizontal size={20} />
          </button>

          {showMenu && (
            <div className="post-menu">
              {isOwner ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      setEditText(post.text || "");
                      setEditing(true);
                    }}
                  >
                    <Pencil size={15} /> Edit post
                  </button>

                  {post.audience === "local" && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMenu(false);
                        onSharePublic?.(post);
                      }}
                    >
                      <Globe2 size={15} /> Share with everyone
                    </button>
                  )}

                  <button
                    type="button"
                    className="danger-action"
                    onClick={() => {
                      setShowMenu(false);
                      onDelete(post._id);
                    }}
                  >
                    <Trash2 size={15} /> Delete post
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    setShowReport(true);
                  }}
                >
                  <Flag size={15} /> Report post
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {post.category && <div className="post-labels"><span className="post-category">{post.category}</span></div>}

      {editing ? (
        <form className="post-inline-editor" onSubmit={saveEdit}>
          <label htmlFor={"edit-post-" + post._id}>Edit your post</label>
          <textarea id={"edit-post-" + post._id} autoFocus rows={4} maxLength={2000} value={editText} onChange={(event) => setEditText(event.target.value)} />
          <div className="post-inline-editor-actions"><small>{editText.length}/2000</small>
            <button type="button" disabled={savingEdit} onClick={() => setEditing(false)}>Cancel</button>
            <button type="submit" disabled={savingEdit || (!editText.trim() && !post.imageUrl && !post.videoUrl)}>{savingEdit ? "Saving…" : "Save changes"}</button>
          </div>
        </form>
      ) : <p className="post-text">{post.text}</p>}

      {(post.videoUrl || post.imageUrl || post.mediaUrl || post.media?.url) && (
        <div className="post-media">
          {(post.videoUrl || post.media?.type === "video") ? (
            <video controls preload="metadata" src={post.videoUrl || post.media?.url || post.mediaUrl} />
          ) : (
            <img src={post.imageUrl || post.media?.url || post.mediaUrl} alt="Post attachment" loading="lazy" />
          )}
        </div>
      )}

      <div className="post-stats">
        <span>
          <Heart size={14} /> {reactionCount} reaches
        </span>
        <button
          type="button"
          className="text-button"
          onClick={() => setShowComments((value) => !value)}
        >
          {commentCount} comments
        </button>
      </div>

      <div className="post-actions">
        <button
          type="button"
          className={`post-action ${post.reactedByMe ? "is-active" : ""}`}
          onClick={() => onReach(post._id)}
        >
          <Heart size={17} fill={post.reactedByMe ? "currentColor" : "none"} />
          Reach
        </button>

        <button
          type="button"
          className="post-action"
          onClick={() => setShowComments((value) => !value)}
        >
          <MessageCircle size={17} />
          Comment
        </button>
      </div>

      {localError && (
        <p className="form-error" role="alert">
          {localError}
        </p>
      )}

      {showComments && (
        <section className="post-comments">
          {comments.map((comment, index) => (
            <div
              className="post-comment"
              key={comment._id || `${comment.createdAt}-${index}`}
            >
              <strong>{comment.author?.fullName || "VerifiedNG member"}</strong>
              <p>{comment.text}</p>
              <span className="comment-date">
                {formatDate(comment.createdAt)}
              </span>
            </div>
          ))}

          {!comments.length && (
            <p className="muted small">
              No comments yet. Start the conversation.
            </p>
          )}

          <form className="comment-form" onSubmit={submitComment}>
            <input
              type="text"
              value={commentText}
              onChange={(event) => setCommentText(event.target.value)}
              placeholder="Write a comment..."
              maxLength={1000}
              aria-label="Write a comment"
            />
            <button
              type="submit"
              aria-label="Send comment"
              disabled={!commentText.trim() || sendingComment}
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}

      {showReport && (
        <form className="report-form" onSubmit={submitReport}>
          <h4>Report this post</h4>
          <label>
            Reason
            <select
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
            >
              {reportReasons.map((reason) => (
                <option key={reason.value} value={reason.value}>
                  {reason.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Additional details (optional)
            <textarea
              value={reportDetails}
              onChange={(event) => setReportDetails(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Tell us a little more..."
            />
          </label>

          <div className="report-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => setShowReport(false)}
              disabled={sendingReport}
            >
              Cancel
            </button>
            <button type="submit" disabled={sendingReport}>
              {sendingReport ? "Sending..." : "Submit report"}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
