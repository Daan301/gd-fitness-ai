from .models import Food,Program,asjson

def foods():
    generic="Estimare generică rotunjită, USDA SR Legacy. Ajustează după produs și preparare."
    oats="USDA SR Legacy · FDC 169705, ovăz integral. https://fdc.nal.usda.gov/food-details/169705/nutrients"
    rice="USDA SR Legacy · FDC 169757, orez fiert fără sare. https://fdc.nal.usda.gov/food-details/169757/nutrients"
    tvp="Eticheta Bob’s Red Mill TVP, date convertite din porția de 23 g. https://www.bobsredmill.com/product/tvp-textured-veg-protein"
    entries=[
        ("oats","Ovăz integral","uscat",389,16.89,66.27,6.9,10.6,2,429,oats),
        ("tvp","Soia texturată (TVP)","uscat",347.8,52.17,39.13,0,17.39,0,2569.6,tvp),
        ("chicken-raw","Pulpă de pui fără piele","crud",120,20,0,4,None,None,None,generic),
        ("chicken-cooked","Pulpă de pui fără piele","gătit",179,25,0,8,None,None,None,generic),
        ("rice-dry","Orez alb cu bob lung","uscat",365,7.1,80,0.7,1.3,None,None,generic),
        ("rice-cooked","Orez alb cu bob lung","gătit",130,2.69,28.17,0.28,0.4,1,35,rice),
        ("potato-raw","Cartof","crud",77,2,17.5,0.1,2.1,None,None,generic),
        ("potato-cooked","Cartof fiert","gătit",87,1.9,20.1,0.1,1.8,None,None,generic),
        ("egg-raw","Ou întreg, fără coajă","crud",143,12.6,0.7,9.5,0,None,None,generic),
        ("egg-cooked","Ou fiert, fără coajă","gătit",155,12.6,1.1,10.6,0,None,None,generic),
        ("veg","Legume mixte congelate","crud",65,3,13,0.5,4,None,None,generic),
        ("banana","Banană, fără coajă","crud",89,1.1,22.8,0.3,2.6,None,None,generic),
        ("honey","Miere","ca atare",304,0.3,82.4,0,0.2,None,None,generic),
        ("yogurt","Iaurt grecesc natur 0%","ca atare",59,10.2,3.6,0.4,0,None,None,generic),
        ("bread","Pâine albă","ca atare",266,8.9,49.4,3.3,2.7,None,None,generic),
        ("oil","Ulei de măsline","ca atare",884,0,0,100,0,None,None,generic),
        ("butter","Unt","ca atare",717,0.9,0.1,81.1,0,None,None,generic),
    ]
    keys=("name","state","kcal","protein","carbs","fat","fiber","sodium","potassium","source")
    for fid,*values in entries: yield fid,asjson(Food(**dict(zip(keys,values))))
def starter_program():
    exercises=[("Presă pentru picioare","Cvadricepși","",8,12),("Ramat la bara T","Spate","Biceps",8,12),
               ("Împins cu gantere la piept","Piept","Triceps",8,12),("Ridicări laterale","Umeri","",12,18),
               ("Flexii cu gantere","Biceps","Antebrațe",8,12),("Ridicări pe vârfuri","Gambe","",12,18)]
    return asjson(Program(title="Full body de bază",exercises=[dict(name=n,muscle=m,indirect=i,sets=2 if m in {"Umeri","Biceps","Gambe"} else 3,low=a,high=b) for n,m,i,a,b in exercises]))
