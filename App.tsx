
import React from 'react';
import ImageEditor from './components/ImageEditor';

const App: React.FC = () => {
  return (
    <div className="min-h-screen bg-slate-900 font-sans antialiased">
      <main className="container mx-auto px-4 py-8 md:py-12">
        <header className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-teal-400">
            Gemini Image Editor
          </h1>
          <p className="mt-4 text-lg text-slate-400 max-w-2xl mx-auto">
            Bring your creative visions to life. Upload an image, describe your edits, and watch the magic happen.
          </p>
        </header>
        <ImageEditor />
      </main>
        <footer className="text-center py-6 mt-12 border-t border-slate-800">
            <p className="text-slate-500">Powered by Gemini 2.5 Flash Image</p>
        </footer>
    </div>
  );
};

export default App;
