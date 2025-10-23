import { GoogleGenAI, Modality } from "@google/genai";
import type { ImageFile } from '../types';

// Per project guidelines, the API key is expected to be available in the execution context via process.env.API_KEY.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const handleApiResponse = (response: any): string => {
    const firstCandidate = response.candidates?.[0];

    if (!firstCandidate || !firstCandidate.content?.parts?.length) {
      const feedback = response.promptFeedback;
      if (feedback?.blockReason) {
        throw new Error(`Request was blocked. Reason: ${feedback.blockReason}.`);
      }
      throw new Error("The model returned an empty response. This could be due to safety filters or an issue with the prompt.");
    }

    const imagePart = firstCandidate.content.parts.find(part => part.inlineData);

    if (imagePart?.inlineData) {
      return imagePart.inlineData.data;
    }
    
    const textResponse = response.text;
    if (textResponse) {
        throw new Error(`Model did not return an image. Response: "${textResponse.trim()}"`);
    }

    throw new Error("No image data found in the API response, and no text explanation was provided.");
}

export const editImage = async (image: ImageFile, prompt: string): Promise<string> => {
  if (!image.base64 || !prompt) {
    throw new Error("Image data and prompt are required.");
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            inlineData: {
              data: image.base64,
              mimeType: image.mimeType,
            },
          },
          {
            text: prompt,
          },
        ],
      },
      config: {
        responseModalities: [Modality.IMAGE],
      },
    });

    return handleApiResponse(response);
  } catch (error) {
    console.error("Error calling Gemini API:", error);
    const errorMessage = error instanceof Error ? error.message : "An unknown error occurred while generating the image.";
    throw new Error(`Failed to edit image: ${errorMessage}`);
  }
};


export const editImageWithMask = async (image: ImageFile, mask: ImageFile, prompt: string): Promise<string> => {
  if (!image.base64 || !mask.base64 || !prompt) {
    throw new Error("Image data, mask, and prompt are required.");
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            text: `You are an expert image editor. Use the second image provided as a mask. In the first image, edit ONLY the masked area (non-black area in the mask) according to the following instruction, blending it seamlessly with the rest of the image: "${prompt}"`,
          },
          {
            inlineData: {
              data: image.base64,
              mimeType: image.mimeType,
            },
          },
          {
            inlineData: {
              data: mask.base64,
              mimeType: mask.mimeType,
            },
          },
        ],
      },
      config: {
        responseModalities: [Modality.IMAGE],
      },
    });

    return handleApiResponse(response);
  } catch (error) {
    console.error("Error calling Gemini API with mask:", error);
    const errorMessage = error instanceof Error ? error.message : "An unknown error occurred while generating the image.";
    throw new Error(`Failed to edit image with mask: ${errorMessage}`);
  }
};