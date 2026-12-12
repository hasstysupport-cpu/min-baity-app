package qa.flash.pickerprobe;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.InputStream;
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
      intent.setType("image/jpeg");
      startActivityForResult(intent, 7);
    });
    layout.addView(pick);
    result = new TextView(this);
    result.setText("No selection yet");
    layout.addView(result);
    image = new ImageView(this);
    layout.addView(image, new LinearLayout.LayoutParams(-1, 360));
    setContentView(layout);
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
