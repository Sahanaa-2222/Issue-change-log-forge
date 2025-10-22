import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { storage } from "@forge/api";

// Utility: Check if a project has access to the app
const checkProjectAccess = async (projectKey) => {
  try {
    const allowedProjects = (await storage.get("allowedProjects")) || [];
    // If no projects are yet configured, allow access (initial setup)
    if (allowedProjects.length === 0) {
      console.log("No projects configured yet, allowing for initial setup");
      return true;
    }
    return allowedProjects.includes(projectKey);
  } catch (error) {
    console.error("Error checking project access:", error);
    return false;
  }
};

// Utility: Check if the current user is a site admin
const checkSiteAdminAccess = async () => {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself?expand=groups`);
    if (!res.ok) return false;
    const user = await res.json();
    const groups = user.groups?.items || [];
    return (
      groups.some((g) => ["site-admins", "jira-administrators", "org-admins"].includes(g.name))
    );
  } catch (error) {
    console.error("Error checking admin access:", error);
    return false;
  }
};

// Utility: Get project key from issue key
const getProjectKeyFromIssue = async (issueKey) => {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=project`);
    if (!res.ok) return null;
    const issue = await res.json();
    return issue.fields?.project?.key || null;
  } catch (error) {
    console.error("Error fetching project key:", error);
    return null;
  }
};

// Utility: Parse relative time filters into date cutoff
const parseRelativeTime = (filterValue) => {
  const now = new Date();
  switch (filterValue) {
    case "24h": return new Date(now.getTime() - 24 * 60 * 60 * 1000);
    case "7d": return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case "30d": return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case "6m": {
      const date = new Date(now);
      date.setMonth(date.getMonth() - 6);
      return date;
    }
    case "1y": {
      const date = new Date(now);
      date.setFullYear(date.getFullYear() - 1);
      return date;
    }
    default: return null; // For "all" or undefined
  }
};

// Fetch comments for an issue
const fetchIssueComments = async (issueKey, cutoffDate) => {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`);
    if (!res.ok) {
      console.error(`Error fetching comments for ${issueKey}:`, res.status);
      return [];
    }
    const json = await res.json();
    return (json.comments || [])
      .filter((c) => !cutoffDate || new Date(c.created) >= cutoffDate)
     .map((c) => ({
  issueKey,
  type: "comment",
  author: c.author?.displayName || "Unknown",
  authorAvatarUrl: c.author?.avatarUrls?.["48x48"] || c.author?.avatarUrls?.["24x24"] || "",
  content: c.body?.content?.[0]?.content?.[0]?.text || c.body || "Comment content unavailable",
  created: new Date(c.created).toISOString(),
  updated: c.updated ? new Date(c.updated).toISOString() : null,
  id: c.id,
}));
  } catch (error) {
    console.error(`Error fetching comments for ${issueKey}:`, error);
    return [];
  }
};

// Fetch attachments for an issue
const fetchIssueAttachments = async (issueKey, cutoffDate) => {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=attachment`);
    if (!res.ok) {
      console.error(`Error fetching attachments for ${issueKey}:`, res.status);
      return [];
    }
    const json = await res.json();
    const attachments = json.fields?.attachment || [];
    return attachments
      .filter((a) => !cutoffDate || new Date(a.created) >= cutoffDate)
      .map((a) => ({
  issueKey,
  type: "attachment",
  author: a.author?.displayName || "Unknown",
  authorAvatarUrl: a.author?.avatarUrls?.["48x48"] || a.author?.avatarUrls?.["24x24"] || "",
  filename: a.filename,
  size: a.size,
  mimeType: a.mimeType,
  created: new Date(a.created).toISOString(),
  id: a.id,
  content: a.content,
}));
  } catch (error) {
    console.error(`Error fetching attachments for ${issueKey}:`, error);
    return [];
  }
};

// Main resolver for fetching activities
const devSahanaa = async (req) => {
  try {
    console.log("Request received:", JSON.stringify(req, null, 2));
    let issueKeys = req.issueKeys || req.payload?.issueKeys;
    const contextKey = req?.context?.extension?.issue?.key;

    if (!issueKeys) {
      if (contextKey) issueKeys = [contextKey];
      else {
        const singleKey = req.issueKey || req.payload?.issueKey || "KC-24";
        issueKeys = [singleKey];
      }
    }

    // Check project access & app enabled for each issue
    for (const issueKey of issueKeys) {
      const projectKey = await getProjectKeyFromIssue(issueKey);
      if (!projectKey) {
        console.error(`Could not determine project for ${issueKey}`);
        return { error: "Access denied: could not determine project", changelog: [], comments: [], attachments: [], total: 0 };
      }
      const hasAccess = await checkProjectAccess(projectKey);
      if (!hasAccess) {
        console.log(`Access denied for project ${projectKey}`);
        return { error: `Access denied: project ${projectKey} not authorized`, changelog: [], comments: [], attachments: [], total: 0 };
      }
      const projSettings = (await storage.get(`project_${projectKey}_settings`)) || {};
      if (projSettings.enabled === false) {
        return { error: "App disabled for this project", changelog: [], comments: [], attachments: [], total: 0 };
      }
    }

    const rawFilter = req.filter || req.payload?.filter || "all";
    const filterValue = typeof rawFilter === "string" ? rawFilter : rawFilter?.value || "all";
    const cutoffDate = parseRelativeTime(filterValue);

    let changelogItems = [];
    let commentItems = [];
    let attachmentItems = [];

    for (const issueKey of issueKeys) {
      const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?expand=changelog`);
      if (!res.ok) {
        console.error("Jira API error:", res.status);
        continue;
      }
      const json = await res.json();
      const histories = json.changelog?.histories || [];

// Apply cutoff filter if any
const filteredHistories = cutoffDate
  ? histories.filter((h) => new Date(h.created) >= cutoffDate)
  : histories;

// Map into structured changelog entries
const changelogEntries = filteredHistories.flatMap((history) =>
  history.items.map((item) => ({
    issueKey,
    type: "changelog",
    author: history.author?.displayName || "Unknown",
    authorAvatarUrl:
      history.author?.avatarUrls?.["48x48"] ||
      history.author?.avatarUrls?.["24x24"] ||
      "",
    field: item.field,
    from: item.fromString || "-",
    to: item.toString || "-",
    date: new Date(history.created).toISOString(),
  }))
);
      changelogItems = [...changelogItems, ...changelogEntries];

      // Fetch comments & attachments
      const comments = await fetchIssueComments(issueKey, cutoffDate);
      const attachments = await fetchIssueAttachments(issueKey, cutoffDate);
      commentItems = [...commentItems, ...comments];
      attachmentItems = [...attachmentItems, ...attachments];
    }

    const totalCount = changelogItems.length + commentItems.length + attachmentItems.length;
    const result = {
      changelog: changelogItems,
      comments: commentItems,
      attachments: attachmentItems,
      total: totalCount,
    };

    console.log("Summary counts:", {
      changelog: changelogItems.length,
      comments: commentItems.length,
      attachments: attachmentItems.length,
      total: totalCount,
    });

    return result;

  } catch (err) {
    console.error("Error in main resolver:", err);
    return { error: err.message, changelog: [], comments: [], attachments: [], total: 0 };
  }
};

// Admin: Get allowed projects
const getAllowedProjects = async () => {
  const isAdmin = await checkSiteAdminAccess();
  if (!isAdmin) return { error: "Admin privileges required" };
  const allowedProjects = (await storage.get("allowedProjects")) || [];
  return { allowedProjects };
};

// Admin: Add project
const addAllowedProject = async ({ projectKey }) => {
  const isAdmin = await checkSiteAdminAccess();
  if (!isAdmin) return { error: "Admin privileges required" };
  if (!projectKey) return { error: "Project key is required" };

  const allowedProjects = (await storage.get("allowedProjects")) || [];
  if (!allowedProjects.includes(projectKey)) {
    allowedProjects.push(projectKey);
    await storage.set("allowedProjects", allowedProjects);
  }
  return { success: true, allowedProjects };
};

// Admin: Remove project
const removeAllowedProject = async ({ projectKey }) => {
  const isAdmin = await checkSiteAdminAccess();
  if (!isAdmin) return { error: "Admin privileges required" };
  if (!projectKey) return { error: "Project key is required" };

  const allowedProjects = (await storage.get("allowedProjects")) || [];
  const updated = allowedProjects.filter(k => k !== projectKey);
  await storage.set("allowedProjects", updated);
  return { success: true, allowedProjects: updated };
};

// Get all projects
const getAllProjects = async () => {
  const isAdmin = await checkSiteAdminAccess();
  if (!isAdmin) return { error: "Admin privileges required" };
  const res = await api.asUser().requestJira(route`/rest/api/3/project`);
  if (!res.ok) return { error: "Failed to fetch projects" };
  const projects = await res.json();
  return { projects: projects.map(p => ({ key: p.key, name: p.name, projectTypeKey: p.projectTypeKey })) };
};

// Exported resolver registration
const resolver = new Resolver();

resolver.define("devSahanaa", devSahanaa);
resolver.define("getAllowedProjects", getAllowedProjects);
resolver.define("addAllowedProject", addAllowedProject);
resolver.define("removeAllowedProject", removeAllowedProject);
resolver.define("getAllProjects", getAllProjects);

// Export handler
export const handler = resolver.getDefinitions();
