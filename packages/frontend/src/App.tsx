import { Routes, Route } from 'react-router-dom';
import TopicSearchPage from './pages/TopicSearchPage';
import ResourceCatalogPage from './pages/ResourceCatalogPage';
import CourseViewPage from './pages/CourseViewPage';
import ResourceDetailPage from './pages/ResourceDetailPage';
import QuizPage from './pages/QuizPage';
import MyLearningPage from './pages/MyLearningPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<TopicSearchPage />} />
      <Route path="/my-learning" element={<MyLearningPage />} />
      <Route path="/catalog/:searchId" element={<ResourceCatalogPage />} />
      <Route path="/course/:courseId" element={<CourseViewPage />} />
      <Route path="/course/:courseId/resource/:resourceId" element={<ResourceDetailPage />} />
      <Route path="/course/:courseId/quiz/:resourceId" element={<QuizPage />} />
    </Routes>
  );
}
