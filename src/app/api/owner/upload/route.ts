import { uploadPhoto } from "@/lib/services/photo-upload";

export async function POST(request: Request) {
  return uploadPhoto(request, true);
}
