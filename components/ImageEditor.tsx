import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { ImageFile } from '../types';
import { editImage, editImageWithMask } from '../services/geminiService';
import { UploadIcon, SparklesIcon, DownloadIcon, CompareIcon, WarningIcon, CloseIcon, UndoIcon, RedoIcon, BrushIcon, UrlIcon, FilterIcon, ContrastIcon } from './icons/Icons';
import Spinner from './Spinner';

const promptSuggestions = [
  'Add a retro filter',
  'Make it black and white',
  'Add a magical glow',
  'Change background to a beach',
  'Turn it into a cartoon',
];

const filters = [
    { name: 'Vintage', prompt: 'Apply a vintage filter, giving the image a classic, faded look with slightly desaturated colors and a warm tone.' },
    { name: 'Black & White', prompt: 'Convert this image to a high-contrast, dramatic black and white photograph.' },
    { name: 'Sepia', prompt: 'Apply a sepia tone to this image for a warm, brownish, antique photograph look.' },
    { name: 'Vivid', prompt: 'Enhance the colors to be more vivid and saturated, giving the image a vibrant, punchy look.' },
    { name: 'Cool', prompt: 'Apply a cool color filter, emphasizing blue and cyan tones for a calmer, colder mood.' },
    { name: 'Warm', prompt: 'Apply a warm color filter, emphasizing yellow and orange tones for a cozier, sunnier feel.' },
    { name: 'Cinematic', prompt: 'Give this image a cinematic look, with teal and orange color grading, muted highlights, and deepened shadows.' },
    { name: 'Lomo', prompt: 'Apply a Lomo camera effect, with high contrast, saturated colors, and a slight vignette around the edges.' },
]

interface EditHistoryEntry {
  imageBase64: string;
  prompt: string;
}

const ImageEditor: React.FC = () => {
  const [originalImage, setOriginalImage] = useState<ImageFile | null>(null);
  const [history, setHistory] = useState<EditHistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [prompt, setPrompt] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState<boolean>(false);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [isFetchingUrl, setIsFetchingUrl] = useState<boolean>(false);
  
  // Annotation state
  const [isAnnotating, setIsAnnotating] = useState<boolean>(false);
  const [brushSize, setBrushSize] = useState<number>(30);
  const [brushCursorPos, setBrushCursorPos] = useState<{ x: number, y: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const isDrawing = useRef<boolean>(false);
  const lastPos = useRef<{ x: number; y: number } | null>(null);

  // Contrast state
  const [isAdjustingContrast, setIsAdjustingContrast] = useState<boolean>(false);
  const [contrastValue, setContrastValue] = useState<number>(0);

  const currentEditedImage = history[historyIndex]?.imageBase64 || null;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        setError('Please upload a valid image file (e.g., JPEG, PNG).');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        setOriginalImage({
          base64: base64String,
          mimeType: file.type,
          name: file.name,
        });
        setHistory([]);
        setHistoryIndex(-1);
        setError(null);
        setIsAnnotating(false);
      };
      reader.onerror = () => {
        setError('Failed to read the image file.');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleUrlUpload = async () => {
    if (!imageUrl.trim()) {
        setError('Please enter a valid image URL.');
        return;
    }
    setIsFetchingUrl(true);
    setError(null);

    try {
        const response = await fetch(imageUrl);

        if (!response.ok) {
            throw new Error(`Failed to fetch image. Server responded with status: ${response.status}`);
        }

        const contentType = response.headers.get('Content-Type');
        if (!contentType || !contentType.startsWith('image/')) {
            throw new Error('The provided URL does not point to a valid image file.');
        }

        const blob = await response.blob();
        const reader = new FileReader();
        reader.onloadend = () => {
            const base64String = (reader.result as string).split(',')[1];
            const imageName = imageUrl.substring(imageUrl.lastIndexOf('/') + 1) || 'image.png';
            setOriginalImage({
                base64: base64String,
                mimeType: blob.type,
                name: imageName.split('?')[0], // Remove query params from name
            });
            setHistory([]);
            setHistoryIndex(-1);
            setIsAnnotating(false);
            setImageUrl('');
        };
        reader.onerror = () => {
            throw new Error('Failed to process the fetched image data.');
        };
        reader.readAsDataURL(blob);

    } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'An unknown error occurred.';
        setError(`Failed to load from URL. ${errorMessage} Please check the URL and CORS policy of the server.`);
    } finally {
        setIsFetchingUrl(false);
    }
  };
  
  const getMaskFromCanvas = (): ImageFile | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvas.width;
    tempCanvas.height = canvas.height;
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) return null;

    tempCtx.fillStyle = 'black';
    tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
    tempCtx.drawImage(canvas, 0, 0);

    const maskDataUrl = tempCanvas.toDataURL('image/png');
    const maskBase64 = maskDataUrl.split(',')[1];
    
    // Check if mask is empty (all black)
    const pixelData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height).data;
    const hasDrawing = pixelData.some((channel, i) => (i + 1) % 4 !== 0 && channel !== 0);

    if (!hasDrawing) {
        setError("Please draw on the image to select a region to edit.");
        return null;
    }
    
    return {
        base64: maskBase64,
        mimeType: 'image/png',
        name: 'mask.png'
    };
  }

  const handleGenerate = useCallback(async (currentPrompt: string) => {
    const imageForEditing = currentEditedImage 
        ? { base64: currentEditedImage, mimeType: 'image/png', name: 'edited.png' } 
        : originalImage;

    if (!imageForEditing || !currentPrompt.trim()) {
      setError('Please upload an image and provide an edit description.');
      return;
    }
    setIsLoading(true);
    setError(null);
    setShowOriginal(false);
    
    let maskFile: ImageFile | null = null;
    if (isAnnotating) {
        maskFile = getMaskFromCanvas();
        if (!maskFile) {
            setIsLoading(false);
            return;
        }
    }

    try {
      // The image sent for a standard edit should always be the original to avoid cumulative degradation
      const baseImageForEdit = (isAnnotating && imageForEditing) ? imageForEditing : originalImage!;
      
      const generatedImageBase64 = isAnnotating && maskFile
        ? await editImageWithMask(baseImageForEdit, maskFile, currentPrompt)
        : await editImage(baseImageForEdit, currentPrompt);

      const newHistoryEntry: EditHistoryEntry = { imageBase64: generatedImageBase64, prompt: currentPrompt };
      const newHistory = history.slice(0, historyIndex + 1);
      
      setHistory([...newHistory, newHistoryEntry]);
      setHistoryIndex(newHistory.length);
      setIsAnnotating(false); // Exit annotation mode on success

    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
      setIsLoading(false);
    }
  }, [originalImage, history, historyIndex, isAnnotating, currentEditedImage]);

  const applyAIGeneration = async (promptToApply: string) => {
    const imageForEditing = currentEditedImage ? { base64: currentEditedImage, mimeType: 'image/png', name: 'edited.png' } : originalImage;
    if (!imageForEditing) {
        setError("Please upload an image before applying an effect.");
        return;
    }
    
    setIsLoading(true);
    setError(null);
    setShowOriginal(false);
    
    try {
        const generatedImageBase64 = await editImage(imageForEditing, promptToApply);
        const newHistoryEntry: EditHistoryEntry = { imageBase64: generatedImageBase64, prompt: promptToApply };
        const newHistory = history.slice(0, historyIndex + 1);

        setHistory([...newHistory, newHistoryEntry]);
        setHistoryIndex(newHistory.length);
        setPrompt(promptToApply);
    } catch (err) {
        setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
        setIsLoading(false);
    }
  }
  
  const handleApplyContrast = async () => {
    if (contrastValue === 0) {
        setIsAdjustingContrast(false);
        return;
    }

    const magnitude = Math.abs(contrastValue);
    const direction = contrastValue > 0 ? 'Increase' : 'Decrease';
    let strength = '';

    if (magnitude <= 25) strength = 'slightly';
    else if (magnitude <= 50) strength = 'moderately';
    else if (magnitude <= 75) strength = 'significantly';
    else strength = 'dramatically';

    const contrastPrompt = `${direction} the contrast ${strength}.`;
    
    setIsAdjustingContrast(false);
    await applyAIGeneration(contrastPrompt);
    setContrastValue(0);
  };


  const handleUndo = () => {
    if (historyIndex >= 0) { // Can undo to original state
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      if (newIndex >= 0) {
        setPrompt(history[newIndex].prompt);
      } else {
        setPrompt(''); // Back to original state
      }
      setIsAnnotating(false);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      setPrompt(history[newIndex].prompt);
      setIsAnnotating(false);
    }
  };
  
  const getMousePos = (e: MouseEvent): {x: number, y: number} => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;

      return {
          x: (e.clientX - rect.left) * scaleX,
          y: (e.clientY - rect.top) * scaleY
      };
  }

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    isDrawing.current = true;
    const pos = getMousePos(e.nativeEvent);
    lastPos.current = pos;
    draw(e.nativeEvent, true);
  };

  const draw = (e: MouseEvent, isSinglePoint = false) => {
    if (!isDrawing.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const pos = getMousePos(e);

    if (ctx && (lastPos.current || isSinglePoint)) {
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = brushSize;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.moveTo(lastPos.current?.x ?? pos.x, lastPos.current?.y ?? pos.y);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
        lastPos.current = pos;
    }
  };

  const stopDrawing = () => {
    isDrawing.current = false;
    lastPos.current = null;
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (imageContainerRef.current) {
        const rect = imageContainerRef.current.getBoundingClientRect();
        setBrushCursorPos({
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        });
    }
    draw(e.nativeEvent);
  };
  
  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  
  useEffect(() => {
    if (isAnnotating && canvasRef.current && currentEditedImage) {
        const canvas = canvasRef.current;
        const img = new Image();
        img.onload = () => {
            if(canvasRef.current) {
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
            }
        };
        img.src = `data:image/png;base64,${currentEditedImage}`;
    }
  }, [isAnnotating, currentEditedImage]);

  const canGenerate = (originalImage || currentEditedImage) && prompt.trim().length > 0 && !isLoading;
  const canUndo = historyIndex >= 0;
  const canRedo = historyIndex < history.length - 1;
  const isEditingMode = isAnnotating || isAdjustingContrast;

  const displayedImageSrc = showOriginal
    ? `data:${originalImage?.mimeType};base64,${originalImage?.base64}`
    : `data:image/png;base64,${currentEditedImage}`;
  
  const resultImageSrc = `data:image/png;base64,${currentEditedImage}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-fade-in">
      {/* Input Panel */}
      <div className="bg-slate-800/50 p-6 rounded-2xl shadow-lg border border-slate-700 flex flex-col space-y-6">
        <h2 className="text-2xl font-bold text-slate-100 border-b border-slate-700 pb-3">1. Upload & Describe</h2>
        
        <div className="flex-grow">
          {originalImage ? (
            <div className="relative group">
              <img src={`data:${originalImage.mimeType};base64,${originalImage.base64}`} alt="Original" className="w-full h-auto max-h-[350px] object-contain rounded-lg" />
              <button onClick={() => { setOriginalImage(null); setHistory([]); setHistoryIndex(-1); setIsAnnotating(false); }} className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-2 leading-none w-8 h-8 flex items-center justify-center text-xl font-bold opacity-0 group-hover:opacity-100 transition-opacity focus:opacity-100" aria-label="Remove image">
                &times;
              </button>
            </div>
          ) : (
            <div className="border-2 border-dashed border-slate-600 rounded-lg p-8 text-center flex flex-col items-center justify-center h-full hover:border-indigo-500 transition-colors">
              <UploadIcon className="w-12 h-12 text-slate-500 mb-4" />
              <label htmlFor="file-upload" className="cursor-pointer bg-slate-700 text-slate-200 px-4 py-2 rounded-md hover:bg-slate-600 transition-colors">
                Choose an Image
              </label>
              <input id="file-upload" type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
              <p className="text-sm text-slate-500 mt-2">PNG, JPG, GIF up to 10MB</p>
              
              <div className="relative flex py-5 items-center w-full">
                <div className="flex-grow border-t border-slate-600"></div>
                <span className="flex-shrink mx-4 text-slate-500 text-sm">OR</span>
                <div className="flex-grow border-t border-slate-600"></div>
              </div>

              <div className="w-full flex flex-col items-center">
                <div className="relative w-full">
                    <UrlIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 pointer-events-none"/>
                    <input
                        type="text"
                        value={imageUrl}
                        onChange={(e) => setImageUrl(e.target.value)}
                        placeholder="Paste image URL..."
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 pl-10 pr-4 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all"
                        disabled={isFetchingUrl}
                    />
                </div>
                <button
                    onClick={handleUrlUpload}
                    disabled={!imageUrl.trim() || isFetchingUrl}
                    className="mt-3 w-full flex items-center justify-center gap-2 bg-slate-700 text-slate-200 px-4 py-2 rounded-md hover:bg-slate-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {isFetchingUrl ? <Spinner /> : null}
                    {isFetchingUrl ? 'Loading...' : 'Import from URL'}
                </button>
                <p className="text-xs text-slate-600 mt-2">Note: Image server must allow cross-origin requests (CORS).</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col">
            <label htmlFor="prompt" className="mb-2 font-semibold text-slate-300">
              {isAnnotating ? "Describe changes for the selected area" : "Edit Description"}
            </label>
            <div className="relative w-full">
              <textarea
                  id="prompt"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g., Add a retro filter, make it look like a watercolor painting..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-3 pr-10 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all resize-none h-24"
                  disabled={isLoading || isEditingMode}
              />
              {prompt.length > 0 && !isLoading && (
                <button
                  onClick={() => setPrompt('')}
                  className="absolute top-3 right-3 text-slate-400 hover:text-slate-100 transition-colors"
                  aria-label="Clear prompt"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              )}
            </div>
            <div className="text-right text-sm text-slate-500 mt-1">
              {prompt.length} characters
            </div>
        </div>

        <div>
          <p className="text-sm text-slate-400 mb-2">Or try one of these ideas:</p>
          <div className="flex flex-wrap gap-2">
            {promptSuggestions.map((suggestion) => (
              <button 
                key={suggestion}
                onClick={() => setPrompt(suggestion)}
                disabled={isLoading || isEditingMode}
                className="px-3 py-1 bg-slate-700/80 text-slate-300 rounded-full text-sm hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
        
        <div className="space-y-4">
            <div className="flex items-center gap-2">
                <FilterIcon className="w-5 h-5 text-slate-400"/>
                <p className="text-sm text-slate-400">Or apply a quick filter:</p>
            </div>
            <div className="flex flex-wrap gap-2">
                {filters.map((filter) => (
                    <button
                        key={filter.name}
                        onClick={() => applyAIGeneration(filter.prompt)}
                        disabled={isLoading || !originalImage || isEditingMode}
                        className="px-3 py-1 bg-slate-700/80 text-slate-300 rounded-full text-sm hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                        {filter.name}
                    </button>
                ))}
            </div>
        </div>

        <button
          onClick={() => handleGenerate(prompt)}
          disabled={!canGenerate || isEditingMode}
          className={`w-full flex items-center justify-center gap-3 text-lg font-bold py-3 px-6 rounded-lg transition-all ${
            canGenerate && !isEditingMode
              ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg' 
              : 'bg-slate-700 text-slate-500 cursor-not-allowed'
          }`}
        >
          {isLoading ? <Spinner /> : <SparklesIcon className="w-6 h-6" />}
          {isLoading ? 'Generating...' : isAnnotating ? 'Apply Refinements' : 'Generate'}
        </button>
      </div>

      {/* Output Panel */}
      <div className="bg-slate-800/50 p-6 rounded-2xl shadow-lg border border-slate-700 flex flex-col">
        <h2 className="text-2xl font-bold text-slate-100 border-b border-slate-700 pb-3 mb-6">2. Result</h2>
        <div className="flex-grow flex items-center justify-center relative min-h-[400px] bg-slate-900/50 rounded-lg">
          {isLoading && (
              <div className="text-center">
                  <Spinner />
                  <p className="text-slate-400 mt-4 text-lg animate-pulse-fast">AI is working its magic...</p>
              </div>
          )}
          {error && (
            <div className="text-red-300 bg-red-900/50 border border-red-700 p-4 rounded-lg flex items-center gap-3 max-w-sm text-center">
              <WarningIcon className="w-8 h-8 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {!isLoading && !error && currentEditedImage && originalImage && (
            <div className="w-full animate-reveal flex flex-col items-center gap-4">
              <div ref={imageContainerRef} className="relative w-full flex items-center justify-center" style={{ maxHeight: '400px' }}>
                <img 
                    src={isAnnotating || isAdjustingContrast ? resultImageSrc : displayedImageSrc} 
                    alt={isAnnotating ? "Annotating" : (showOriginal ? "Original" : "Edited")} 
                    className="max-w-full max-h-full object-contain rounded-lg transition-all duration-300" 
                    style={{ 
                        opacity: isAnnotating ? 0.7 : 1, 
                        maxHeight: '400px',
                        filter: isAdjustingContrast ? `contrast(${100 + contrastValue}%)` : 'none',
                    }}
                />
                {isAnnotating && (
                    <canvas
                        ref={canvasRef}
                        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 cursor-crosshair ring-2 ring-indigo-400 ring-offset-2 ring-offset-slate-900`}
                        style={{ maxWidth: '100%', maxHeight: '100%' }}
                        onMouseDown={startDrawing}
                        onMouseMove={handleCanvasMouseMove}
                        onMouseUp={stopDrawing}
                        onMouseLeave={() => {
                            stopDrawing();
                            setBrushCursorPos(null);
                        }}
                    />
                )}
                {isAnnotating && brushCursorPos && (
                    <div
                        className="absolute rounded-full border-2 border-white bg-white/25 pointer-events-none"
                        style={{
                            left: `${brushCursorPos.x}px`,
                            top: `${brushCursorPos.y}px`,
                            width: brushSize,
                            height: brushSize,
                            transform: 'translate(-50%, -50%)',
                        }}
                    />
                )}
                {!isEditingMode && <span className="absolute top-2 left-2 bg-black/60 text-white text-xs px-2 py-1 rounded-full">{showOriginal ? "Original" : "Edited"}</span>}
              </div>

              {isAnnotating && (
                <div className="bg-slate-900/80 p-3 rounded-lg w-full max-w-md flex items-center gap-4 animate-fade-in">
                    <label htmlFor="brush-size" className="text-sm font-medium text-slate-300">Brush Size:</label>
                    <input 
                        type="range" 
                        id="brush-size"
                        min="5" 
                        max="100" 
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                        className="flex-grow"
                    />
                    <button onClick={clearCanvas} className="bg-slate-700 hover:bg-slate-600 text-white font-bold py-1 px-3 rounded-md text-sm transition-colors">Clear</button>
                    <button onClick={() => setIsAnnotating(false)} className="bg-red-700 hover:bg-red-600 text-white font-bold py-1 px-3 rounded-md text-sm transition-colors">Cancel</button>
                </div>
              )}
              
              {isAdjustingContrast && (
                <div className="bg-slate-900/80 p-3 rounded-lg w-full max-w-sm flex flex-col items-center gap-3 animate-fade-in">
                    <div className="w-full flex items-center gap-4">
                        <label htmlFor="contrast-slider" className="text-sm font-medium text-slate-300 whitespace-nowrap">Contrast: <span className="font-mono">{contrastValue}</span></label>
                        <input
                            type="range"
                            id="contrast-slider"
                            min="-100"
                            max="100"
                            value={contrastValue}
                            onChange={(e) => setContrastValue(Number(e.target.value))}
                            className="flex-grow"
                        />
                    </div>
                     <div className="flex items-center gap-2">
                        <button onClick={handleApplyContrast} className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-1 px-4 rounded-md text-sm transition-colors">Apply</button>
                        <button onClick={() => { setIsAdjustingContrast(false); setContrastValue(0); }} className="bg-slate-700 hover:bg-slate-600 text-white font-bold py-1 px-3 rounded-md text-sm transition-colors">Cancel</button>
                    </div>
                </div>
              )}


              <div className="flex items-center gap-2 flex-wrap justify-center">
                <button
                  onClick={handleUndo}
                  disabled={!canUndo || isEditingMode}
                  className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white font-bold py-2 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Undo"
                >
                  <UndoIcon className="w-5 h-5" />
                  Undo
                </button>
                 <button
                  onClick={handleRedo}
                  disabled={!canRedo || isEditingMode}
                  className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white font-bold py-2 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Redo"
                >
                  <RedoIcon className="w-5 h-5" />
                  Redo
                </button>
                 <button
                  onClick={() => setIsAdjustingContrast(true)}
                  disabled={isEditingMode || !currentEditedImage}
                  className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white font-bold py-2 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Adjust Contrast"
                >
                    <ContrastIcon className="w-5 h-5" />
                    Adjust Contrast
                </button>
                <button
                  onClick={() => setIsAnnotating(true)}
                  disabled={isEditingMode || !currentEditedImage}
                  className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white font-bold py-2 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Annotate & Refine"
                >
                    <BrushIcon className="w-5 h-5" />
                    Annotate & Refine
                </button>
                <button
                  onClick={() => setShowOriginal(!showOriginal)}
                  disabled={isEditingMode}
                  className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white font-bold py-2 px-4 rounded-lg transition-colors disabled:opacity-50"
                >
                  <CompareIcon className="w-5 h-5" />
                  {showOriginal ? 'View Edited' : 'Compare'}
                </button>
                <a 
                  href={`data:image/png;base64,${currentEditedImage}`} 
                  download={`edited-${originalImage?.name || 'image.png'}`}
                  className={`inline-flex items-center gap-2 bg-teal-600 hover:bg-teal-500 text-white font-bold py-2 px-4 rounded-lg transition-colors ${isEditingMode ? 'opacity-50 pointer-events-none' : ''}`}
                >
                  <DownloadIcon className="w-5 h-5" />
                  Download
                </a>
              </div>
            </div>
          )}
          {!isLoading && !error && !currentEditedImage && (
            <div className="text-center text-slate-500 p-4">
              <SparklesIcon className="w-16 h-16 mx-auto mb-4 opacity-30" />
              <p>Your creative edit will appear here.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ImageEditor;