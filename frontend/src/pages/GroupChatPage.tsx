import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { GroupChatPanel } from '../components/GroupChatPanel';

export const GroupChatPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();

  if (!id) return null;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-4">
      <div className="flex items-center justify-between">
        <Link
          to={`/groups/${id}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Group
        </Link>
        <Link
          to="/orders"
          className="text-xs font-bold text-brand-600 hover:text-brand-700"
        >
          View My Orders
        </Link>
      </div>

      <GroupChatPanel groupId={id} />
    </div>
  );
};
