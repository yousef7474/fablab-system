import React from 'react';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import FollowUpBoard from '../ProjectSupport/FollowUpBoard';

// «قصص النجاح» in the manager dashboard: the accepted support projects,
// their follow-up by the assigned staff member, and the success stories.
const SuccessStories = ({ onCount }) => {
  const theme = useHostTheme();
  return <FollowUpBoard api={api} mode="manager" theme={theme} onCount={onCount} />;
};

export default SuccessStories;
