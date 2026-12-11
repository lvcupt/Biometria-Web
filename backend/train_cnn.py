import os
import json
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, random_split
from torchvision import datasets, transforms

# Ruta relativa desde backend/ hacia tu carpeta de bases de datos
DATA_DIR = r"C:\Users\missa\Downloads\_Resultados\_Resultados\BD\Pruebas\UPHK_Ver\Ecua"
MODEL_PATH = "modelo_biometria.pth"
CLASSES_PATH = "clases_biometria.json"
BATCH_SIZE = 32
EPOCHS = 15
LR = 0.001

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

transform = transforms.Compose([
    transforms.Grayscale(num_output_channels=1),
        transforms.Lambda(lambda img: ImageOps.equalize(img)),
    transforms.Resize((128, 128)),
    transforms.ToTensor(),
])

class BiometriaCNN(nn.Module):
    def __init__(self, num_classes):
        super(BiometriaCNN, self).__init__()
        self.features = nn.Sequential(
            nn.Conv2d(1, 8, kernel_size=3, padding=1),
            nn.BatchNorm2d(8),
            nn.ReLU(),
            nn.MaxPool2d(kernel_size=2, stride=2),

            nn.Conv2d(8, 16, kernel_size=3, padding=1),
            nn.BatchNorm2d(16),
            nn.ReLU(),
            nn.MaxPool2d(kernel_size=2, stride=2),

            nn.Conv2d(16, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.MaxPool2d(kernel_size=2, stride=2),
        )
        self.classifier = nn.Linear(32 * 16 * 16, num_classes)

    def forward(self, x):
        x = self.features(x)
        x = torch.flatten(x, 1)
        x = self.classifier(x)
        return x

if __name__ == "__main__":
    if not os.path.exists(DATA_DIR):
        raise FileNotFoundError(f"No se encontró la carpeta de datos en: {os.path.abspath(DATA_DIR)}")

    full_dataset = datasets.ImageFolder(root=DATA_DIR, transform=transform)
    num_classes = len(full_dataset.classes)

    with open(CLASSES_PATH, "w", encoding="utf-8") as f:
        json.dump(full_dataset.classes, f)

    train_size = int(0.7 * len(full_dataset))
    val_size = len(full_dataset) - train_size
    train_dataset, val_dataset = random_split(full_dataset, [train_size, val_size])

    train_loader = DataLoader(train_dataset, batch_size=BATCH_SIZE, shuffle=True)
    val_loader = DataLoader(val_dataset, batch_size=BATCH_SIZE, shuffle=False)

    model = BiometriaCNN(num_classes).to(device)
    criterion = nn.CrossEntropyLoss()
    optimizer = optim.Adam(model.parameters(), lr=LR)

    print(f"Entrenando CNN en {device} | Sujetos detectados: {num_classes}")

    for epoch in range(EPOCHS):
        model.train()
        running_loss = 0.0
        for images, labels in train_loader:
            images, labels = images.to(device), labels.to(device)
            optimizer.zero_grad()
            outputs = model(images)
            loss = criterion(outputs, labels)
            loss.backward()
            optimizer.step()
            running_loss += loss.item()

        model.eval()
        correct, total = 0, 0
        with torch.no_grad():
            for images, labels in val_loader:
                images, labels = images.to(device), labels.to(device)
                outputs = model(images)
                _, predicted = torch.max(outputs, 1)
                total += labels.size(0)
                correct += (predicted == labels).sum().item()

        acc = 100 * correct / total
        print(f"Época [{epoch+1}/{EPOCHS}] - Loss: {running_loss/len(train_loader):.4f} - Val Acc: {acc:.2f}%")

    torch.save(model.state_dict(), MODEL_PATH)
    print(f"Modelo guardado en backend/{MODEL_PATH}")

