package qa.flash.pickerprobe;

import android.app.Activity;
import android.content.Intent;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;

public class Probe extends Activity {
  TextView result;
  ImageView image;
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    LinearLayout layout = new LinearLayout(this);
    layout.setPadding(24, 36, 24, 0);
    layout.setOrientation(LinearLayout.VERTICAL);
    Button pick = new Button(this);
    pick.setText("Choose synthetic image");
    pick.setOnClickListener(v -> {
      result.setText("Waiting for picker");
      Intent intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
      intent.setType("image/*");
      startActivityForResult(intent, 7);
    });
    layout.addView(pick);
    result = new TextView(this);
    try {
      importGallery();
      result.setText("MediaStore: 4 synthetic images published");
    } catch (Exception e) {
      pick.setEnabled(false);
      result.setText("MediaStore import failed: " + e.getClass().getSimpleName());
    }
    layout.addView(result);
    image = new ImageView(this);
    layout.addView(image, new LinearLayout.LayoutParams(-1, 360));
    setContentView(layout);
  }
  private void importGallery() throws Exception {
    android.content.ContentResolver resolver = getContentResolver();
    Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    // The app instance only runs in a new, disposable Android emulator. Assets
    // are packaged locally and published as ordinary Android gallery images.
    for (int i = 1; i <= 4; i++) {
      String name = "synthetic-" + i + ".jpg";
      ContentValues values = new ContentValues();
      values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
      values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
      values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/FlashPickerQA");
      values.put(MediaStore.Images.Media.IS_PENDING, 1);
      Uri uri = resolver.insert(collection, values);
      if (uri == null) throw new IllegalStateException("No MediaStore URI");
      try (InputStream in = getAssets().open(name); OutputStream out = resolver.openOutputStream(uri)) {
        if (out == null) throw new IllegalStateException("MediaStore output unavailable");
        byte[] bytes = new byte[4096];
        int count;
        while ((count = in.read(bytes)) != -1) out.write(bytes, 0, count);
      }
      values.clear();
      values.put(MediaStore.Images.Media.IS_PENDING, 0);
      if (resolver.update(uri, values, null, null) != 1) throw new IllegalStateException("Image not published");
    }
  }
  @Override protected void onActivityResult(int request, int code, Intent data) {
    super.onActivityResult(request, code, data);
    if (request != 7 || code != RESULT_OK || data == null || data.getData() == null) return;
    try (InputStream in = getContentResolver().openInputStream(data.getData())) {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] buffer = new byte[4096];
      int n;
      while ((n = in.read(buffer)) != -1) digest.update(buffer, 0, n);
      StringBuilder hex = new StringBuilder();
      for (byte b : digest.digest()) hex.append(String.format("%02x", b & 255));
      result.setText("Selected JPEG SHA256: " + hex);
      image.setImageURI(data.getData());
    } catch (Exception e) { result.setText("Cannot read picker selection"); }
  }
}
