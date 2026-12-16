import {
  Archive,
  Bell,
  Bookmark,
  CloudOff,
  Download,
  FolderSearch,
  History,
  Link2,
  MessagesSquare,
  RefreshCw,
  Tags,
  UsersRound,
} from 'lucide-react';
import type { Thread, Tool } from '@/components/workspace-shell/shell';

export interface Example extends Omit<Tool, 'render'> {
  summary: string;
}

export const examples: Example[] = [
  {
    id: 'offline',
    label: '离线查看',
    icon: CloudOff,
    tone: 'blue',
    summary: '没有网络时，只读查看已下载的项目。',
  },
  {
    id: 'chat',
    label: '项目对话',
    icon: MessagesSquare,
    tone: 'purple',
    summary: '在项目下讨论需求，保留相关记录。',
  },
  {
    id: 'sync',
    label: '跨设备同步',
    icon: RefreshCw,
    tone: 'teal',
    summary: '联网时，在手机和电脑间同步最近的修改。',
  },
  {
    id: 'download',
    label: '下载管理',
    icon: Download,
    tone: 'orange',
    summary: '选择要保存在设备上的项目，查看占用空间。',
  },
  {
    id: 'search',
    label: '项目搜索',
    icon: FolderSearch,
    tone: 'blue',
    summary: '通过标题和关键词找到项目。',
  },
  {
    id: 'saved',
    label: '我的收藏',
    icon: Bookmark,
    tone: 'orange',
    summary: '把常用项目放进收藏夹。',
  },
  {
    id: 'history',
    label: '最近浏览',
    icon: History,
    tone: 'purple',
    summary: '从上次读到的位置继续查看。',
  },
  { id: 'tags', label: '项目标签', icon: Tags, tone: 'teal', summary: '给项目分类，按标签筛选。' },
  {
    id: 'members',
    label: '成员协作',
    icon: UsersRound,
    tone: 'purple',
    summary: '邀请同事参与项目，分配访问权限。',
  },
  {
    id: 'sharing',
    label: '链接分享',
    icon: Link2,
    tone: 'blue',
    summary: '通过只读链接分享指定内容。',
  },
  {
    id: 'notify',
    label: '消息通知',
    icon: Bell,
    tone: 'orange',
    summary: '有人提到你时，收到一条提醒。',
  },
  {
    id: 'archive',
    label: '项目归档',
    icon: Archive,
    tone: 'teal',
    summary: '将已结束的项目移出常用列表。',
  },
];

export const initialThreads: Thread[] = [
  {
    id: 'requirements',
    name: '需求讨论',
    messages: [
      { id: 'q1', author: 'user', text: '我想加个离线查看功能，坐飞机时也能看项目。' },
      { id: 'a1', author: 'assistant', text: '离线时可以查看哪些项目？需要支持编辑吗？' },
      { id: 'q2', author: 'user', text: '只看已经下载的项目，先不支持编辑。' },
      {
        id: 'a2',
        author: 'assistant',
        text: '离线时只读，没下载的项目等联网后再打开。\n还有一点要确认，怎么提醒用户本地内容可能已经过期？',
        references: ['offline', 'list'],
      },
    ],
  },
  {
    id: 'sync',
    name: '同步策略',
    messages: [
      { id: 'q1', author: 'user', text: '在电脑上改了内容，手机什么时候能看到？' },
      {
        id: 'a1',
        author: 'assistant',
        text: '手机联网后可以自动同步。离线时保留上次下载的版本，并显示上次同步时间。',
        references: ['sync'],
      },
      { id: 'q2', author: 'user', text: '怎么控制手机上的存储空间？' },
      {
        id: 'a2',
        author: 'assistant',
        text: '可以让用户按项目管理下载内容。移除本地副本时，保留云端的项目。',
        references: ['download', 'list'],
      },
    ],
  },
];

export const replies = [
  '可以在项目标题旁标明上次同步时间，方便核对内容的新旧。',
  '如果本地副本已经过期，仍然可以阅读。联网后再提示更新。',
  '下载管理里可以单独列出需要更新的项目。',
];
