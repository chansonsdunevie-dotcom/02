package com.lrcvideomaker.app;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.arthenica.ffmpegkit.FFmpegKit;
import com.arthenica.ffmpegkit.FFprobeKit;
import com.arthenica.ffmpegkit.MediaInformation;
import com.arthenica.ffmpegkit.MediaInformationSession;
import com.arthenica.ffmpegkit.ReturnCode;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Pont natif Android remplaçant les IPC Electron (src/main/main.js /
 * preload.js) : sélection de fichiers via Storage Access Framework, lecture
 * de métadonnées et export vidéo via FFmpeg (ffmpeg-kit-android), écriture
 * des images de paroles pré-rendues par le Canvas de l'UI web.
 *
 * La logique de construction de la commande FFmpeg (filtres, overlays,
 * timing) reproduit fidèlement celle de main.js afin de garder un rendu
 * identique à la version Windows.
 */
@CapacitorPlugin(name = "NativeBridge")
public class NativeBridgePlugin extends Plugin {

    @PluginMethod
    public void openFile(PluginCall call) {
        List<String> extensions = new ArrayList<>();
        JSArray extArr = call.getArray("extensions");
        try {
            if (extArr != null) {
                for (int i = 0; i < extArr.length(); i++) {
                    extensions.add(String.valueOf(extArr.get(i)).toLowerCase());
                }
            }
        } catch (JSONException ignored) {}

        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");

        String[] mimeTypes = guessMimeTypes(extensions);
        if (mimeTypes != null) {
            intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
        }

        saveCall(call);
        startActivityForResult(call, intent, "openFileResult");
    }

    private String[] guessMimeTypes(List<String> extensions) {
        if (extensions.isEmpty()) return null;
        if (containsAny(extensions, "mp3", "wav", "m4a", "aac")) return new String[]{"audio/*"};
        if (containsAny(extensions, "jpg", "jpeg", "png", "webp")) return new String[]{"image/*"};
        if (containsAny(extensions, "mp4")) return new String[]{"video/*"};
        // .lrc/.txt/.otf/.ttf n'ont pas de type MIME fiable sur tous les
        // fournisseurs de fichiers Android : on laisse "*/*" et on fait
        // confiance au choix de l'utilisateur.
        return null;
    }

    private boolean containsAny(List<String> list, String... values) {
        for (String v : values) if (list.contains(v)) return true;
        return false;
    }

    @ActivityCallback
    private void openFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            JSObject ret = new JSObject();
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }
        try {
            String localPath = copyUriToCache(uri);
            JSObject ret = new JSObject();
            ret.put("canceled", false);
            ret.put("filePath", localPath);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erreur lors de la copie du fichier importé : " + e.getMessage());
        }
    }

    private String copyUriToCache(Uri uri) throws Exception {
        String displayName = "import_" + System.currentTimeMillis();
        Cursor cursor = getContext().getContentResolver().query(uri, null, null, null, null);
        if (cursor != null) {
            try {
                int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (cursor.moveToFirst() && nameIdx >= 0) {
                    String name = cursor.getString(nameIdx);
                    if (name != null && !name.isEmpty()) {
                        displayName = System.currentTimeMillis() + "_" + name;
                    }
                }
            } finally {
                cursor.close();
            }
        }

        File outFile = new File(getContext().getCacheDir(), displayName);
        try (InputStream in = getContext().getContentResolver().openInputStream(uri);
             FileOutputStream out = new FileOutputStream(outFile)) {
            byte[] buffer = new byte[8192];
            int len;
            while (in != null && (len = in.read(buffer)) > 0) {
                out.write(buffer, 0, len);
            }
        }
        return outFile.getAbsolutePath();
    }

    /**
     * Remplace la boîte de dialogue "Enregistrer sous" d'Electron : sur
     * Android, on écrit directement dans le stockage privé de l'app (aucune
     * permission requise), puis on copie automatiquement le résultat final
     * vers la collection publique "Films" via MediaStore une fois l'export
     * terminé (voir copyToPublicMovies).
     */
    @PluginMethod
    public void prepareSaveFile(PluginCall call) {
        String defaultName = call.getString("defaultName", "video_lyrics.mp4");
        File outDir = getContext().getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (outDir != null && !outDir.exists()) outDir.mkdirs();

        String base = defaultName.replaceAll("(?i)\\.mp4$", "");
        File out = new File(outDir, base + ".mp4");
        int counter = 1;
        while (out.exists()) {
            out = new File(outDir, base + "_" + counter + ".mp4");
            counter++;
        }

        JSObject ret = new JSObject();
        ret.put("canceled", false);
        ret.put("filePath", out.getAbsolutePath());
        call.resolve(ret);
    }

    @PluginMethod
    public void getMetadata(PluginCall call) {
        String filePath = call.getString("filePath");
        JSObject ret = new JSObject();
        JSObject format = new JSObject();
        try {
            MediaInformationSession session = FFprobeKit.getMediaInformation(filePath);
            MediaInformation info = session.getMediaInformation();
            if (info != null) {
                format.put("duration", info.getDuration());
                format.put("size", info.getSize());
            }
        } catch (Exception ignored) {
            // Les métadonnées ne sont pas critiques : la durée réelle utilisée
            // par l'app provient du décodage Web Audio côté JS, pas d'ici.
        }
        ret.put("format", format);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveLyricImages(PluginCall call) {
        try {
            JSArray images = call.getArray("images");
            File dir = new File(getContext().getCacheDir(), "lrc-video-maker-" + System.currentTimeMillis());
            dir.mkdirs();

            JSArray pathsOut = new JSArray();
            for (int i = 0; i < images.length(); i++) {
                JSONObject img = images.getJSONObject(i);
                int index = img.getInt("index");
                String dataUrl = img.getString("dataUrl");
                String base64 = dataUrl.replaceFirst("^data:image/png;base64,", "");
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);

                File f = new File(dir, "line_" + index + ".png");
                try (FileOutputStream fos = new FileOutputStream(f)) {
                    fos.write(bytes);
                }
                pathsOut.put(f.getAbsolutePath());
            }

            JSObject ret = new JSObject();
            ret.put("dir", dir.getAbsolutePath());
            ret.put("paths", pathsOut);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erreur lors de la sauvegarde des images de paroles : " + e.getMessage());
        }
    }

    @PluginMethod
    public void cleanupTemp(PluginCall call) {
        String dir = call.getString("dir");
        try {
            if (dir != null) deleteRecursive(new File(dir));
        } catch (Exception ignored) {
            // Le nettoyage est une bonne pratique, pas une opération critique.
        }
        call.resolve();
    }

    private void deleteRecursive(File f) {
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        f.delete();
    }

    @PluginMethod
    public void exportVideo(PluginCall call) {
        try {
            String audioPath = call.getString("audioPath");
            String outputPath = call.getString("outputPath");
            int width = call.getInt("width");
            int height = call.getInt("height");
            int fps = call.getInt("fps");
            double duration = call.getDouble("duration");
            String backgroundType = call.getString("backgroundType", "color");
            String backgroundPath = call.getString("backgroundPath");
            String bgColor = call.getString("bgColor", "000000");
            boolean withMusic = Boolean.TRUE.equals(call.getBoolean("withMusic", true));

            JSONArray lyricsImages = call.getArray("lyricsImages");
            JSONArray notesImages = call.getArray("notesImages");
            JSONArray customTextImages = call.getArray("customTextImages");

            List<String> args = new ArrayList<>();
            List<String> filterComplex = new ArrayList<>();

            // input 0 = audio, toujours lu (même sans musique dans la sortie)
            // pour garder le timing des paroles/notes, comme dans main.js.
            args.add("-i");
            args.add(audioPath);
            int inputIndex = 0;

            String lastLabel = "bg";
            if ("video".equals(backgroundType) && backgroundPath != null) {
                args.add("-i");
                args.add(backgroundPath);
                inputIndex++;
                filterComplex.add("[" + inputIndex + ":v]scale=" + width + ":" + height
                        + ":force_original_aspect_ratio=decrease,setsar=1,crop=" + width + ":" + height
                        + ",fps=" + fps + ",format=yuv420p[bg]");
            } else if ("image".equals(backgroundType) && backgroundPath != null) {
                args.add("-loop");
                args.add("1");
                args.add("-i");
                args.add(backgroundPath);
                inputIndex++;
                filterComplex.add("[" + inputIndex + ":v]scale=" + width + ":" + height
                        + ":force_original_aspect_ratio=decrease,setsar=1,crop=" + width + ":" + height
                        + ",fps=" + fps + ",format=yuv420p[bg]");
            } else {
                String color = (bgColor == null || bgColor.isEmpty()) ? "000000" : bgColor;
                filterComplex.add("color=c=0x" + color + ":s=" + width + "x" + height
                        + ":r=" + fps + ":d=" + duration + "[bg]");
            }

            List<JSONObject> overlays = new ArrayList<>();
            appendOverlayImages(overlays, lyricsImages);
            appendOverlayImages(overlays, notesImages);
            appendOverlayImages(overlays, customTextImages);

            for (int idx = 0; idx < overlays.size(); idx++) {
                JSONObject img = overlays.get(idx);
                args.add("-loop");
                args.add("1");
                args.add("-i");
                args.add(img.getString("path"));
                inputIndex++;

                String imgLabel = "img" + idx;
                String outLabel = (idx == overlays.size() - 1) ? "vout" : ("ov" + idx);

                filterComplex.add("[" + inputIndex + ":v]format=rgba[" + imgLabel + "]");
                filterComplex.add("[" + lastLabel + "][" + imgLabel + "]overlay=0:0:enable='between(t\\,"
                        + img.getDouble("start") + "\\," + img.getDouble("end") + ")'[" + outLabel + "]");
                lastLabel = outLabel;
            }

            if (overlays.isEmpty()) {
                filterComplex.add("[" + lastLabel + "]copy[vout]");
            }

            args.add("-filter_complex");
            args.add(String.join(";", filterComplex));
            args.add("-map");
            args.add("[vout]");
            args.add("-t");
            args.add(String.valueOf(duration));

            if (withMusic) {
                args.add("-map");
                args.add("0:a");
                args.add("-c:a");
                args.add("aac");
                args.add("-b:a");
                args.add("192k");
            }

            args.add("-c:v");
            args.add("libx264");
            args.add("-preset");
            args.add("fast");
            args.add("-crf");
            args.add("23");
            args.add("-movflags");
            args.add("+faststart");
            args.add("-y");
            args.add(outputPath);

            String[] arguments = args.toArray(new String[0]);
            final double finalDuration = duration;
            final String finalOutputPath = outputPath;

            FFmpegKit.executeWithArgumentsAsync(arguments, session -> {
                if (ReturnCode.isSuccess(session.getReturnCode())) {
                    copyToPublicMovies(finalOutputPath);
                    JSObject ret = new JSObject();
                    ret.put("success", true);
                    ret.put("path", finalOutputPath);
                    call.resolve(ret);
                } else {
                    call.reject("Échec de l'export FFmpeg (code retour : " + session.getReturnCode() + ")");
                }
            }, log -> {
                // Logs FFmpeg silencieux ; décommenter pour déboguer :
                // android.util.Log.d("NativeBridge", log.getMessage());
            }, statistics -> {
                JSObject progress = new JSObject();
                double percent = finalDuration > 0
                        ? Math.max(0, Math.min(100.0, (statistics.getTime() / 1000.0) / finalDuration * 100.0))
                        : 0;
                progress.put("percent", percent);
                notifyListeners("exportProgress", progress);
            });

        } catch (Exception e) {
            call.reject("Erreur lors de l'export vidéo : " + e.getMessage());
        }
    }

    private void appendOverlayImages(List<JSONObject> out, JSONArray arr) throws JSONException {
        if (arr == null) return;
        for (int i = 0; i < arr.length(); i++) {
            out.add(arr.getJSONObject(i));
        }
    }

    /**
     * Copie le fichier exporté (stockage privé de l'app) vers la collection
     * publique MediaStore.Video, dossier "Movies/LRC Lyrics Video Maker",
     * pour qu'il apparaisse dans la Galerie / l'app Fichiers de l'utilisateur.
     */
    private void copyToPublicMovies(String sourcePath) {
        try {
            File source = new File(sourcePath);
            ContentValues values = new ContentValues();
            values.put(MediaStore.Video.Media.DISPLAY_NAME, source.getName());
            values.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/LRC Lyrics Video Maker");
            }

            Uri collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
            Uri itemUri = getContext().getContentResolver().insert(collection, values);
            if (itemUri == null) return;

            try (OutputStream out = getContext().getContentResolver().openOutputStream(itemUri);
                 FileInputStream in = new FileInputStream(source)) {
                if (out == null) return;
                byte[] buf = new byte[8192];
                int len;
                while ((len = in.read(buf)) > 0) out.write(buf, 0, len);
            }
        } catch (Exception ignored) {
            // La vidéo reste de toute façon accessible dans le stockage privé
            // de l'app même si cette copie publique échoue.
        }
    }
}
