import argparse,getpass,os
from .db import db,initialize,migrate
from .security import set_password

def main():
    p=argparse.ArgumentParser(description="Administrare locală GD Fitness AI")
    p.add_argument("command",choices=["init","password"])
    command=p.parse_args().command
    os.umask(0o077)
    migrate()
    with db(True) as c:
        exists=c.execute("SELECT 1 FROM account").fetchone()
        if exists and command=="init": raise SystemExit("Contul există deja. Folosește password pentru resetarea parolei.")
        if not exists and command=="password": raise SystemExit("Inițializează mai întâi contul.")
        pw=getpass.getpass("Parolă nouă (minimum 12 caractere): ")
        if pw!=getpass.getpass("Confirmă parola: "): raise SystemExit("Cele două parole diferă.")
        try: set_password(c,pw)
        except ValueError as exc: raise SystemExit(str(exc))
    initialize()
    print("Cont pregătit. Deschide GD Fitness AI și autentifică-te.")
if __name__=="__main__": main()
