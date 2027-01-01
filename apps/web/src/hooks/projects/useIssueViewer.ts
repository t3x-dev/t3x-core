import { createContext, useContext } from 'react';
import type { IssueViewer } from '@/domain/project/issues';

/** The page of a public project sets this. Everywhere else the reader has access to the project. */
export const IssueViewerContext = createContext<IssueViewer>('team');

export const useIssueViewer = () => useContext(IssueViewerContext);
