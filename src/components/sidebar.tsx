"use client";

/* eslint-disable @next/next/no-img-element */

import { useState, useEffect, useCallback, type SyntheticEvent } from "react";
import { useSession, signOut } from "next-auth/react";
import { useTheme } from "@/components/theme-provider";
import {
  MessageSquarePlus,
  Search,
  Sun,
  Moon,
  LogOut,
  Trash2,
  ChevronLeft,
  ChevronRight,
  BrainCircuit,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
} from "lucide-react";

interface Chat {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface SidebarProps {
  currentChatId: string | null;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  refreshTrigger: number;
}

export function Sidebar({
  currentChatId,
  onSelectChat,
  onNewChat,
  refreshTrigger,
}: SidebarProps) {
  const { data: session, status } = useSession();
  const { theme, toggleTheme } = useTheme();
  const [chats, setChats] = useState<Chat[]>([]);
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [openMenuChatId, setOpenMenuChatId] = useState<string | null>(null);
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [pinnedChatIds, setPinnedChatIds] = useState<string[]>([]);
  const [profilePhotoFailed, setProfilePhotoFailed] = useState(false);
  const profilePhotoSrc =
    session?.user && status === "authenticated"
      ? session.user.image ||
        `/api/profile-photo?user=${encodeURIComponent(
          session.user.email || session.user.id
        )}`
      : "";
  const userInitial =
    session?.user?.name?.trim().charAt(0).toUpperCase() ||
    session?.user?.email?.trim().charAt(0).toUpperCase() ||
    "U";

  useEffect(() => {
    const savedPinnedChats = window.localStorage.getItem("ai-planner-pinned-chats");
    if (savedPinnedChats) {
      setPinnedChatIds(JSON.parse(savedPinnedChats) as string[]);
    }
  }, []);

  const savePinnedChatIds = (ids: string[]) => {
    setPinnedChatIds(ids);
    window.localStorage.setItem("ai-planner-pinned-chats", JSON.stringify(ids));
  };

  const fetchChats = useCallback(async () => {
    const params = search ? `?search=${encodeURIComponent(search)}` : "";
    const res = await fetch(`/api/chats${params}`);
    if (res.ok) {
      const data = await res.json();
      setChats(data);
    }
  }, [search]);

  useEffect(() => {
    fetchChats();
  }, [fetchChats, refreshTrigger]);

  useEffect(() => {
    setProfilePhotoFailed(false);
  }, [session?.user?.email, status]);

  const handleDelete = async (chatId: string, e: SyntheticEvent) => {
    e.stopPropagation();
    const res = await fetch("/api/chats", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId }),
    });
    if (res.ok) {
      savePinnedChatIds(pinnedChatIds.filter((id) => id !== chatId));
      setOpenMenuChatId(null);
      fetchChats();
      if (currentChatId === chatId) {
        onNewChat();
      }
    }
  };

  const startRename = (chat: Chat, e: SyntheticEvent) => {
    e.stopPropagation();
    setRenamingChatId(chat.id);
    setRenameValue(chat.title);
    setOpenMenuChatId(null);
  };

  const submitRename = async (chatId: string) => {
    const title = renameValue.trim();
    if (!title) {
      setRenamingChatId(null);
      return;
    }

    const res = await fetch("/api/chats", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, title }),
    });

    if (res.ok) {
      setChats((current) =>
        current.map((chat) => (chat.id === chatId ? { ...chat, title } : chat))
      );
      setRenamingChatId(null);
    }
  };

  const togglePin = (chatId: string, e: SyntheticEvent) => {
    e.stopPropagation();
    const nextPinnedChatIds = pinnedChatIds.includes(chatId)
      ? pinnedChatIds.filter((id) => id !== chatId)
      : [chatId, ...pinnedChatIds];

    savePinnedChatIds(nextPinnedChatIds);
    setOpenMenuChatId(null);
  };

  const groupChats = (chats: Chat[]) => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today.getTime() - 86400000);
    const weekAgo = new Date(today.getTime() - 7 * 86400000);

    const pinnedChats = chats.filter((chat) => pinnedChatIds.includes(chat.id));
    const unpinnedChats = chats.filter((chat) => !pinnedChatIds.includes(chat.id));

    const groups: { label: string; chats: Chat[] }[] = [
      { label: "Pinned", chats: pinnedChats },
      { label: "Today", chats: [] },
      { label: "Yesterday", chats: [] },
      { label: "Previous 7 Days", chats: [] },
      { label: "Older", chats: [] },
    ];

    unpinnedChats.forEach((chat) => {
      const date = new Date(chat.updatedAt);
      if (date >= today) groups[1].chats.push(chat);
      else if (date >= yesterday) groups[2].chats.push(chat);
      else if (date >= weekAgo) groups[3].chats.push(chat);
      else groups[4].chats.push(chat);
    });

    return groups.filter((g) => g.chats.length > 0);
  };

  if (collapsed) {
    return (
      <div className="sidebar sidebar-collapsed">
        <button
          onClick={() => setCollapsed(false)}
          className="sidebar-toggle-btn"
          title="Expand sidebar"
        >
          <ChevronRight size={18} />
        </button>
        <button onClick={onNewChat} className="sidebar-icon-btn" title="New Chat">
          <MessageSquarePlus size={20} />
        </button>
        <div className="sidebar-collapsed-spacer" />
        <button onClick={toggleTheme} className="sidebar-icon-btn" title="Toggle theme">
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        {profilePhotoSrc && !profilePhotoFailed ? (
          <img
            src={profilePhotoSrc}
            alt="Profile"
            className="sidebar-avatar-small"
            onError={() => setProfilePhotoFailed(true)}
          />
        ) : session?.user ? (
          <div className="sidebar-avatar-small sidebar-avatar-fallback">{userInitial}</div>
        ) : (
          null
        )}
      </div>
    );
  }

  return (
    <div className="sidebar">
      {/* Header */}
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <BrainCircuit size={22} className="sidebar-brand-icon" />
          <span className="sidebar-brand-text">AI Planner Chat</span>
        </div>
        <button
          onClick={() => setCollapsed(true)}
          className="sidebar-toggle-btn"
          title="Collapse sidebar"
        >
          <ChevronLeft size={18} />
        </button>
      </div>

      {/* New Chat Button */}
      <button onClick={onNewChat} className="new-chat-btn" id="new-chat-button">
        <MessageSquarePlus size={18} />
        <span>New Chat</span>
      </button>

      {/* Search */}
      <div className="sidebar-search">
        <Search size={16} className="sidebar-search-icon" />
        <input
          type="text"
          placeholder="Search chats..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sidebar-search-input"
          id="search-chats-input"
        />
      </div>

      {/* Chat History */}
      <div className="sidebar-chats">
        {groupChats(chats).map((group) => (
          <div key={group.label} className="chat-group">
            <div className="chat-group-label">{group.label}</div>
            {group.chats.map((chat) => (
              <div
                key={chat.id}
                onClick={() => onSelectChat(chat.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectChat(chat.id);
                  }
                }}
                className={`chat-item ${
                  currentChatId === chat.id ? "chat-item-active" : ""
                }`}
                role="button"
                tabIndex={0}
              >
                {renamingChatId === chat.id ? (
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => submitRename(chat.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        submitRename(chat.id);
                      }
                      if (e.key === "Escape") {
                        setRenamingChatId(null);
                      }
                    }}
                    className="chat-item-rename-input"
                    autoFocus
                  />
                ) : (
                  <>
                    {pinnedChatIds.includes(chat.id) && (
                      <Pin size={13} className="chat-item-pin" />
                    )}
                    <span className="chat-item-title">{chat.title}</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuChatId((current) => (current === chat.id ? null : chat.id));
                  }}
                  className="chat-item-menu-btn"
                  title="Chat options"
                >
                  <MoreVertical size={15} />
                </button>
                {openMenuChatId === chat.id && (
                  <div className="chat-item-menu" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={(e) => startRename(chat, e)}>
                      <Pencil size={14} />
                      Rename
                    </button>
                    <button type="button" onClick={(e) => togglePin(chat.id, e)}>
                      {pinnedChatIds.includes(chat.id) ? <PinOff size={14} /> : <Pin size={14} />}
                      {pinnedChatIds.includes(chat.id) ? "Unpin" : "Pin"}
                    </button>
                    <button type="button" onClick={(e) => handleDelete(chat.id, e)} className="danger">
                      <Trash2 size={14} />
                      Delete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
        {chats.length === 0 && (
          <div className="sidebar-empty">
            <p>No chats yet</p>
            <p className="sidebar-empty-hint">Start a new conversation!</p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="sidebar-footer">
        <button onClick={toggleTheme} className="theme-toggle-btn" id="theme-toggle">
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
        </button>
        {session?.user && (
          <div className="sidebar-user">
            {profilePhotoSrc && !profilePhotoFailed ? (
              <img
                src={profilePhotoSrc}
                alt="Profile"
                className="sidebar-avatar"
                onError={() => setProfilePhotoFailed(true)}
              />
            ) : (
              <div className="sidebar-avatar sidebar-avatar-fallback">{userInitial}</div>
            )}
            <div className="sidebar-user-info">
              <span className="sidebar-user-name">{session.user.name}</span>
              <span className="sidebar-user-email">{session.user.email}</span>
            </div>
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="sidebar-logout-btn"
              title="Sign out"
              id="sign-out-button"
            >
              <LogOut size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
